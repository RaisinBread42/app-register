import {randomUUID} from 'node:crypto';
import {expect, test, type Page} from '@playwright/test';
import {contrast} from '../src/lib/ui/test/theme-tokens';
import {VIEWPORTS} from './e2e-config';
import {freshWorkspaceAdmin, signedInSession} from './fresh-workspace';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';
import {partRgb, tokenRgb} from './theme-colours';

/**
 * [115] The redesigned shell (Figma 30:2598 light, 32:4382 dark) under each system colour scheme: the app follows
 * prefers-color-scheme with no toggle, the side nav and top bar keep every destination and control, and the shell
 * passes axe in both. Fictional demo data only.
 */
const SCHEMES = (['light', 'dark'] as const).map((colorScheme) => ({
  colorScheme,
  headingColour: tokenRgb('--color-text-primary', colorScheme),
  sideNavColour: partRgb({on: 'side-nav', thing: 'background-color'}, colorScheme),
}));

const API = {authorization: `Bearer ${process.env.APP_REGISTER_API_KEY}`};
/** WCAG 1.4.11: a keyboard focus ring needs 3:1 against what is next to it. */
const AA_NON_TEXT = 3;
/** The narrowest the top bar search may get and still take a few typed words. */
const TYPABLE_SEARCH_WIDTH = 120;
const [PHONE, , DESKTOP] = VIEWPORTS;

/** Archives a new application from its page, which leaves the archive toast with its Undo. */
async function archiveAnApplication(page: Page) {
  const {people} = (await (await page.request.get('/api/people', {headers: API})).json()) as {people: {id: string; status: string}[]};
  const data = {name: `Shell Toast ${randomUUID().slice(0, 6)}`, kind: 'in_house', criticality: 'low', ownerId: people.find((person) => person.status === 'active')!.id};
  const {app} = (await (await page.request.post('/api/apps', {headers: {...API, 'idempotency-key': randomUUID()}, data})).json()) as {app: {id: string}};
  await page.goto(`/applications/${app.id}`);
  await page.getByRole('button', {name: 'More actions'}).click();
  await page.getByRole('menuitem', {name: 'Archive'}).click();
  await page.getByRole('alertdialog').getByRole('button', {name: 'Archive application'}).click();
  await expect(page).toHaveURL(/\/applications$/);
}

/** The focused control's keyboard ring and the surface just behind it, as hex; null when no ring is drawn. */
async function focusRing(page: Page): Promise<{ring: string; surface: string} | null> {
  return page.evaluate(() => {
    const hex = (colour: string) => `#${(colour.match(/\d+/g) ?? []).slice(0, 3).map((value) => Number(value).toString(16).padStart(2, '0')).join('')}`;
    const isPainted = (colour: string) => colour !== 'rgba(0, 0, 0, 0)' && colour !== 'transparent';
    // Astryx draws the ring on the control itself or on its field wrapper, as an outline or on the wrapper's ::after.
    for (let owner = document.activeElement; owner; owner = owner.parentElement) {
      for (const pseudo of [null, '::after']) {
        const style = getComputedStyle(owner, pseudo);
        if (style.outlineStyle === 'none' || style.outlineWidth === '0px' || !isPainted(style.outlineColor)) continue;
        let behind = owner.parentElement;
        while (behind && !isPainted(getComputedStyle(behind).backgroundColor)) behind = behind.parentElement;
        return {ring: hex(style.outlineColor), surface: hex(getComputedStyle(behind ?? document.documentElement).backgroundColor)};
      }
    }
    return null;
  });
}

for (const scheme of SCHEMES) {
  test.describe(`with the system set to ${scheme.colorScheme}`, () => {
    test.use({colorScheme: scheme.colorScheme});

    test(`AC2: the app follows the system's ${scheme.colorScheme} scheme, with no switch of its own`, async ({page}) => {
      await page.goto('/applications');
      await expect(page.getByRole('heading', {level: 1, name: 'Applications'})).toHaveCSS('color', scheme.headingColour);
      await expect(page.locator('.astryx-side-nav').first()).toHaveCSS('background-color', scheme.sideNavColour);
      await expect(page.locator('html')).not.toHaveAttribute('data-theme');
      await expect(page.getByRole('button', {name: /dark|light|theme/i})).toHaveCount(0);
    });

    test(`AC3/AC4/AC5: the side nav and top bar keep every destination and control, and pass axe (${scheme.colorScheme})`, async ({page}) => {
      await page.goto('/');
      const nav = page.getByRole('navigation').first();
      await expect(nav.getByText('Workspace', {exact: true})).toBeVisible();
      for (const name of [/^Overview( \d+)?$/, /^Applications( \d+)?$/, /^Notices( \d+)?$/, /^Governance$/, /^Settings$/]) {
        await expect(nav.getByRole('link', {name})).toBeVisible();
      }
      await expect(page.getByRole('navigation', {name: 'Breadcrumb'})).toBeVisible();
      await expect(page.getByRole('searchbox', {name: 'Search applications'})).toBeVisible();
      await expect(page.getByRole('button', {name: 'About this data'})).toBeVisible();
      await expectNoAxeViolations(page);
      await captureAtAllWidths(page, `shell-overview-${scheme.colorScheme}`);
      await page.goto('/applications');
      await expectNoAxeViolations(page);
      await captureAtAllWidths(page, `shell-applications-${scheme.colorScheme}`);
    });

    test(`the archive toast's Undo stays readable on the toast's inverted surface (${scheme.colorScheme})`, async ({page}) => {
      await archiveAnApplication(page);
      await expect(page.getByRole('region', {name: 'Notifications'}).getByRole('button', {name: 'Undo'})).toBeVisible();
      await page.mouse.move(0, 0);
      await expectNoAxeViolations(page);
    });

    test(`the keyboard focus ring is at least 3:1 against the surface behind it (${scheme.colorScheme})`, async ({page}) => {
      await page.goto('/applications');
      const type = page.getByRole('combobox', {name: 'Type'});
      await type.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      await expect(type).toBeFocused();
      const drawn = await focusRing(page);
      expect(drawn, 'a keyboard focus ring is drawn').not.toBeNull();
      expect(contrast(drawn!.ring, drawn!.surface), JSON.stringify(drawn)).toBeGreaterThanOrEqual(AA_NON_TEXT);
    });
  });
}

test('on a phone the top bar leaves the Demo badge out so the search has room; the Demo banner still says the data is fictional', async ({browser}) => {
  test.setTimeout(120_000);
  const {page, token} = await signedInSession(browser, await freshWorkspaceAdmin());
  const loaded = await page.request.post('/api/demo-data', {headers: {authorization: `Bearer ${token}`, 'idempotency-key': randomUUID()}});
  expect(loaded.ok(), await loaded.text()).toBe(true);
  const badge = page.getByText('Demo', {exact: true});
  await page.setViewportSize(DESKTOP);
  await page.goto('/applications');
  await expect(badge).toBeVisible();

  await page.setViewportSize(PHONE);
  await page.goto('/applications');
  await expect(page.getByText('Demo data', {exact: true})).toBeVisible();
  await expect(badge).toHaveCount(0);
  const search = await page.getByRole('searchbox', {name: 'Search applications'}).boundingBox();
  expect(search?.width ?? 0, 'the search is wide enough to type in').toBeGreaterThanOrEqual(TYPABLE_SEARCH_WIDTH);
  await expectNoHorizontalScroll(page);
  await expectNoAxeViolations(page);
  await page.context().close();
});
