import {randomUUID} from 'node:crypto';
import {expect, test, type Browser, type Locator, type Page} from '@playwright/test';
import {freshWorkspaceAdmin, signedInSession} from './fresh-workspace';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';
import {THEME} from './theme-colours';

/**
 * [77] Notices matches its approved mockup (docs/design/screens.md): the header counts what is open and what to act on
 * now, with the shortcuts as key caps; a segmented view switch beside compact filters; on a wide screen the grouped list
 * with the selected notice in a panel beside it (What to do and its actions first, then the evidence as label and value
 * pairs); on a narrow one the drawer. Read-only tests use the seeded workspace; the rest make their own. Fictional data.
 */

/** The theme's colours as the browser reports them, read from the built theme (theme-colours.ts). */
const ACCENT = THEME.accent;
const TEXT_ERROR = THEME.textError;

const rows = (page: Page) => page.locator('a[data-inbox-row]');
const panel = (page: Page) => page.getByRole('region', {name: 'Selected notice'});
/** [118] The footnote beside Copy fix instructions, so "review" is not taken for "fix". */
const FOOTNOTE = 'Mark reviewing records your review; it does not apply a fix.';
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const settled = (page: Page) =>
  page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== 'running' || animation.effect?.getTiming().iterations === Infinity));

/** Visible, button-sized things filled with the accent, traced to their control (the [70] AC2 test's method). */
async function primariesIn(page: Page, scope: ReturnType<Page['locator']>): Promise<string[]> {
  await settled(page);
  return scope.evaluate((root, accent) => {
    const filled = [...root.querySelectorAll('*')].filter((element) => element.getBoundingClientRect().height >= 20 && element.checkVisibility() && getComputedStyle(element).backgroundColor === accent);
    return [...new Set(filled.map((element) => element.closest('button, a')?.textContent?.trim() ?? element.tagName))];
  }, ACCENT);
}

/** A workspace of its own: Harbour Bookings uses xlsx 0.20.3 with two advisories a person recorded; Payroll Cloud's notice deadline is in 6 days. */
async function workspace(browser: Browser) {
  const {page, token} = await signedInSession(browser, await freshWorkspaceAdmin());
  const post = async (path: string, data: unknown) => {
    const response = await page.request.post(path, {headers: {authorization: `Bearer ${token}`, 'idempotency-key': randomUUID()}, data});
    expect(response.ok(), `${path} ${await response.text()}`).toBe(true);
    return response.json();
  };
  const owner = await post('/api/people', {name: 'Robin Calm', email: `robin.${randomUUID().slice(0, 8)}@example.test`});
  const harbour = (await post('/api/apps', {name: 'Harbour Bookings', kind: 'in_house', ownerId: owner.person.id, repositoryUrl: 'https://git.example.test/acme/harbour-bookings'})).app as {id: string};
  await post(`/api/apps/${harbour.id}/dependencies`, {name: 'xlsx', currentVersion: '0.20.3', vulnerabilities: ['GHSA-4r6h-8v6p-xvw6', 'GHSA-5pgg-2g8v-p4x9']});
  const payroll = (await post('/api/apps', {name: 'Payroll Cloud', kind: 'saas', ownerId: owner.person.id, renewalDate: day(36), noticeDeadline: day(6)})).app as {id: string};
  return {page, harbour, payroll};
}

test('AC header: "N open · M high-priority notices · checked …" with the high-priority count in the error colour, the shortcuts as key caps, and Add a notice quiet; ? lists the shortcuts', async ({page}) => {
  await page.goto('/notices');
  await expect(page.getByRole('heading', {level: 1, name: 'Notices'})).toBeVisible();
  await expect(page.getByText(/^\d+ open · [1-9]\d* high-priority notices? · (checked .+|not checked yet)$/)).toBeVisible();
  expect(await page.getByText(/^[1-9]\d* high-priority notices?$/).evaluate((element) => getComputedStyle(element).color)).toBe(TEXT_ERROR);
  // Astryx key caps show a letter as on the keyboard (capital) and name it for screen readers.
  await expect(page.locator('kbd:visible')).toHaveText(['J', 'K', 'R', '?']);
  await expect(page.getByText('Keys:', {exact: true})).toBeVisible();
  const add = page.getByRole('button', {name: 'Add a notice'});
  await expect(add).toBeVisible();
  expect(await add.evaluate((element) => getComputedStyle(element).backgroundColor), 'Add a notice is not the primary').not.toBe(ACCENT);

  await expect(rows(page).first()).toBeVisible();
  await page.getByRole('heading', {level: 1, name: 'Notices'}).click();
  await page.keyboard.press('?');
  await expect(page.getByRole('heading', {name: 'Keyboard shortcuts'})).toBeVisible();
});

test('AC controls: Open N | Snoozed N | Handled as a segmented switch beside compact filters; every URL the inbox accepts still works and shows what is set', async ({page}) => {
  await page.goto('/notices');
  await expect(page.getByRole('radio', {name: /^Open \d+$/, checked: true})).toBeVisible();
  await expect(page.getByRole('radio', {name: /^Snoozed \d+$/})).toBeVisible();
  await expect(page.getByRole('radio', {name: 'Handled', exact: true})).toBeVisible();
  const said = {Application: 'All applications', Kind: 'Any kind', Severity: 'Any severity', Order: 'By urgency'};
  for (const [name, text] of Object.entries(said)) {
    await expect(page.getByRole('combobox', {name}), name).toContainText(text);
  }
  const radio = (await page.getByRole('radio', {name: /^Open/}).boundingBox())!;
  const kind = (await page.getByRole('combobox', {name: 'Kind'}).boundingBox())!;
  expect(Math.abs(radio.y + radio.height / 2 - (kind.y + kind.height / 2)), 'the filters sit beside the switch').toBeLessThan(12);

  await page.getByRole('radio', {name: /^Snoozed/}).click();
  await expect(page).toHaveURL(/\/notices\?status=snoozed$/);

  await page.goto('/notices?severity=critical&category=security&group=app');
  await expect(page.getByRole('combobox', {name: 'Severity'})).toContainText('Critical');
  await expect(page.getByRole('combobox', {name: 'Kind'})).toContainText('Security advisory');
  await expect(page.getByRole('combobox', {name: 'Order'})).toContainText('Group by application');
  await expect(rows(page)).toHaveCount(1);

  await page.goto('/notices?status=handled_recently');
  await expect(page.getByRole('radio', {name: 'Handled', checked: true})).toBeVisible();
  await expect(page.getByText(/^Showing notices handled in the last \d+ days\.$/)).toBeVisible();
  await page.goto('/notices?status=all');
  await expect(page.getByText('Showing every notice: open, snoozed and handled.')).toBeVisible();
  await expect(page.getByRole('link', {name: 'Show open notices'})).toBeVisible();
  await expectNoAxeViolations(page);
});

test('AC wide: the grouped list with the first notice beside it, without changing the URL; the selected row is highlighted; rows say which application and when', async ({page}) => {
  await page.setViewportSize({width: 1280, height: 900});
  await page.goto('/notices');
  const first = rows(page).first();
  const title = (await first.textContent())!;
  await expect(panel(page).getByRole('heading', {level: 2, name: title})).toBeVisible();
  await expect(page).toHaveURL(/\/notices$/);
  const list = (await page.getByRole('region', {name: 'Notices list'}).boundingBox())!;
  const side = (await panel(page).boundingBox())!;
  expect(side.x, 'the panel sits beside the list').toBeGreaterThanOrEqual(list.x + list.width);
  expect(Math.abs(side.y - list.y), 'both start at the same height').toBeLessThan(4);
  const item = page.getByRole('listitem').filter({has: page.getByRole('link', {name: title, exact: true})});
  await expect(item).toHaveAttribute('aria-current', 'true');
  await expect(item).toContainText(/ · (just now|\d+ min ago|\d+ h ago|yesterday|\d+ days ago)$/);
  await expect(page.getByRole('heading', {level: 2, name: /^High priority · \d+$/})).toBeVisible();
  expect(await primariesIn(page, page.getByRole('main')), 'one primary on the page').toHaveLength(1);
  await expectNoHorizontalScroll(page);
  await expectNoAxeViolations(page);
  await page.screenshot({path: 'e2e-artifacts/screenshots/notices-mockup-1280.png', fullPage: true});
});

test('AC panel: pill, kind, status and owner, the title and what it affects; What to do with its actions (one primary); then the evidence as label and value pairs', async ({browser}) => {
  const {page, harbour} = await workspace(browser);
  await page.setViewportSize({width: 1440, height: 1000});
  await page.goto('/notices');
  await rows(page).filter({hasText: 'GHSA-4r6h-8v6p-xvw6'}).click();
  await expect(page).toHaveURL(/notice=/);
  const side = panel(page);
  await expect(side.getByRole('heading', {level: 2})).toHaveText(/GHSA-4r6h-8v6p-xvw6/);
  await expect(side.getByRole('heading', {level: 2}), 'a chosen notice takes focus').toBeFocused();
  await expect(side.getByText('Security advisory · New · not assigned', {exact: true})).toBeVisible();
  await expect(side.getByText('Unrated', {exact: true})).toBeVisible();
  await expect(side.getByText('Affects Harbour Bookings, which uses xlsx 0.20.3.', {exact: true})).toBeVisible();
  await expect(side.getByRole('link', {name: 'Harbour Bookings'})).toHaveAttribute('href', `/applications/${harbour.id}`);

  const buttons = await side.getByRole('button').allTextContents();
  expect(buttons.map((text) => text.trim()).filter(Boolean), 'the actions, in the Figma order: Copy fix with the next step, then the primary and the rest').toEqual(['Copy fix instructions', 'Mark reviewing', 'Assign owner', 'Snooze', 'Mark handled']);
  expect(await primariesIn(page, side)).toEqual(['Mark reviewing']);
  await expect(side.getByText(FOOTNOTE, {exact: true}), '[118] the footnote shows beside Copy fix instructions').toBeVisible();
  const top = async (locator: ReturnType<Page['locator']>) => (await locator.boundingBox())!.y;
  expect(await top(side.getByRole('heading', {name: 'What to do'}))).toBeLessThan(await top(side.getByRole('button', {name: 'Mark reviewing'})));
  expect(await top(side.getByRole('button', {name: 'Assign owner'}))).toBeLessThan(await top(side.getByText('What happened', {exact: true})));

  const labels = await side.locator('dt').allTextContents();
  expect(labels).toEqual(['What happened', 'Why we think so', 'Source', 'Also on this package']);
  await expect(side.getByText(/^Entered by a person · first found .+ · last checked .+$/)).toBeVisible();
  await expect(side.getByText('GHSA-5pgg-2g8v-p4x9 recorded on xlsx, Unrated', {exact: true})).toBeVisible();
  await expectNoAxeViolations(page);
  await page.screenshot({path: 'e2e-artifacts/screenshots/notices-mockup-panel-1440.png', fullPage: true});
  await page.context().close();
});

test('#119 in the panel: Copy fix instructions copies that notice\'s Markdown with the application, its repository and the package; when the browser refuses, a dialog shows it', async ({browser}) => {
  const {page} = await workspace(browser);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/notices');
  await rows(page).filter({hasText: 'GHSA-4r6h-8v6p-xvw6'}).click();
  await panel(page).getByRole('button', {name: 'Copy fix instructions'}).click();
  await expect(page.getByRole('region', {name: 'Notifications'}).getByText('Fix instructions copied')).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('# Fix open notices in Harbour Bookings');
  expect(copied).toContain('Repository: https://git.example.test/acme/harbour-bookings');
  expect(copied).toContain('## xlsx');
  expect(copied).toContain('GHSA-4r6h-8v6p-xvw6');
  expect(copied, 'that notice only').not.toContain('GHSA-5pgg-2g8v-p4x9');

  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new DOMException('Refused', 'NotAllowedError'));
    document.execCommand = () => false;
  });
  await panel(page).getByRole('button', {name: 'Copy fix instructions'}).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', {name: 'Copy the fix instructions'})).toBeVisible();
  await expect(dialog.getByRole('textbox', {name: 'Fix instructions'})).toHaveValue(/# Fix open notices in Harbour Bookings/);
  await expectNoAxeViolations(page);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(panel(page), 'Escape in the dialog leaves the panel open').toBeVisible();
  await page.context().close();
});

test('AC deadline: a deadline row says when it is due instead of its severity, and its panel offers Record decision on the Licences tab, not Copy fix instructions', async ({browser}) => {
  const {page, payroll} = await workspace(browser);
  await page.goto('/notices');
  const item = page.getByRole('listitem').filter({has: rows(page).filter({hasText: 'Payroll Cloud'})});
  await expect(item).toContainText(/Due in \d+ days/);
  await expect(page.getByRole('heading', {level: 2, name: /^Due soon · 1$/})).toBeVisible();
  await rows(page).filter({hasText: 'Payroll Cloud'}).click();
  const side = panel(page);
  await expect(side.getByText(/^Due in \d+ days$/)).toBeVisible();
  await expect(side.getByRole('button', {name: 'Copy fix instructions'})).toHaveCount(0);
  await expect(side.getByText(FOOTNOTE, {exact: true}), '[118] no fix to apply on a deadline, so no footnote about one').toHaveCount(0);
  const record = side.getByRole('link', {name: 'Record decision'});
  await expect(record).toHaveAttribute('href', `/applications/${payroll.id}?tab=licence`);
  expect(await primariesIn(page, side)).toEqual(['Mark reviewing']);
  await record.click();
  await expect(page).toHaveURL(new RegExp(`/applications/${payroll.id}\\?tab=licence`));
  await page.context().close();
});

test('AC choose and close: choosing a row shows it beside the list and moves focus to its title; the shortcuts still work; Escape closes the panel and returns focus to the row', async ({page}) => {
  await page.goto('/notices');
  const second = rows(page).nth(1);
  const title = (await second.textContent())!;
  await second.click();
  await expect(page).toHaveURL(/notice=/);
  await expect(panel(page).getByRole('heading', {level: 2, name: title})).toBeFocused();
  await expect(page.getByRole('listitem').filter({has: page.getByRole('link', {name: title, exact: true})})).toHaveAttribute('aria-current', 'true');
  await expect(page.getByRole('dialog'), 'the panel is not modal').toHaveCount(0);

  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(/notice=/);
  await expect(second).toBeFocused();
  await page.keyboard.press('j');
  await expect(rows(page).nth(2)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(panel(page).getByRole('heading', {level: 2, name: (await rows(page).nth(2).textContent())!})).toBeVisible();
});

test('AC narrow: below about 1024 px nothing shows beside the list, and a notice opens in the drawer as before', async ({page}) => {
  await page.setViewportSize({width: 900, height: 900});
  await page.goto('/notices');
  await expect(rows(page).first()).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  await rows(page).first().click();
  const drawer = page.getByRole('dialog');
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole('heading', {name: 'What to do'})).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  await expectNoAxeViolations(page);
  await page.setViewportSize({width: 360, height: 780});
  await settled(page);
  await page.screenshot({path: 'e2e-artifacts/screenshots/notices-mockup-drawer-360.png'});
});

test('AC states: no sideways scroll and axe clean at 360, 768 and 1280 px; screenshots of each', async ({page}) => {
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({width, height: 900});
    await page.goto('/notices');
    await expect(rows(page).first()).toBeVisible();
    await expectNoHorizontalScroll(page);
    await expectNoAxeViolations(page);
  }
  await captureAtAllWidths(page, 'notices-mockup');
});

/** [118] Visible primary buttons (Astryx marks the variant on the button), by their text: no colour is hard-coded. */
const primariesByVariant = (root: Locator) =>
  root.evaluate((element) =>
    [...element.querySelectorAll('button[data-variant="primary"], a[data-variant="primary"]')]
      .filter((button) => (button as HTMLElement).checkVisibility())
      .map((button) => button.textContent?.trim() ?? ''),
  );

test('[118] ADV118-E4 the open notice has exactly one primary (by variant, not by a hard-coded colour), with no form and with each form open', async ({page}) => {
  await page.goto('/notices');
  await rows(page).filter({hasText: 'prototype pollution'}).first().click();
  const side = panel(page);
  await expect(side.getByRole('button', {name: 'Copy fix instructions'})).toBeVisible();
  const seen: Record<string, string[]> = {none: await primariesByVariant(side)};
  for (const opener of ['Mark handled', 'Snooze', 'Assign owner']) {
    await side.getByRole('button', {name: opener, exact: true}).click();
    await expect(side.getByRole('button', {name: 'Cancel'})).toBeVisible();
    seen[opener] = await primariesByVariant(side);
    await side.getByRole('button', {name: 'Cancel'}).click();
  }
  expect(Object.fromEntries(Object.entries(seen).map(([key, list]) => [key, list.length])), JSON.stringify(seen)).toEqual({none: 1, 'Mark handled': 1, Snooze: 1, 'Assign owner': 1});
});
