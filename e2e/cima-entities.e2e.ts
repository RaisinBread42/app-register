import {randomUUID} from 'node:crypto';
import {expect, test, type Page} from '@playwright/test';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/** [93] Governance › CIMA: the nav item, adding a legal entity, its thirteen tabs with their empty states, axe and the keyboard. Fictional names only. */

const TABS = ['Overview', 'Controls', 'Assets', 'Providers', 'Contracts', 'Risks', 'Calendar', 'Incidents', 'Continuity', 'Evidence & Findings', 'Assessment & board', 'Reports', 'Settings'];
const EMPTY_TITLES: Record<string, string> = {
  // [94] The entity is a mutual fund, which the CIMA cybersecurity pack does not apply to (R1 3.1 footnote 1).
  Controls: 'CIMA cybersecurity: Rule and Statement of Guidance (April 2023)',
  Assets: 'No assets yet',
  Providers: 'No providers yet',
  Contracts: 'No contracts yet',
  // [99] The Risks tab is live: its register's own empty state, below the missing tolerance, keeps the placeholder's title.
  Risks: 'No risks yet',
  // [102] The Calendar tab is live: with nothing dated yet (every date a gap), its heading keeps the placeholder's title.
  Calendar: 'No dates yet',
  Incidents: 'No incidents yet',
  Continuity: 'No continuity plans yet',
  'Evidence & Findings': 'No evidence yet',
  // [101] No schedule is set and nothing is assessed yet.
  'Assessment & board': 'No assessment yet',
  Reports: 'No snapshots yet',
};

const tabLink = (page: Page, name: string) => page.getByRole('navigation').filter({has: page.getByRole('link', {name: 'Controls', exact: true})}).getByRole('link', {name, exact: true});

/** An empty state's title (its text is also in the empty state's live region, so find it as the heading). */
const emptyState = (page: Page, title: string) => page.getByRole('heading', {name: title, exact: true});

/** Adds an entity through the dialog, as an Admin does, and opens it. */
async function addEntity(page: Page): Promise<string> {
  const name = `Harbour Trust ${randomUUID().slice(0, 6)} Ltd`;
  await page.goto('/governance/cima');
  await page.getByRole('button', {name: 'Add legal entity'}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'Legal name'}).fill(name);
  await dialog.getByRole('combobox', {name: 'Licence type'}).click();
  await page.getByRole('option', {name: 'Investment fund (mutual)'}).click();
  await expectNoAxeViolations(page);
  await dialog.getByRole('button', {name: 'Add legal entity'}).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('link', {name}).click();
  await expect(page.getByRole('heading', {level: 1, name})).toBeVisible();
  return name;
}

test('Governance › CIMA opens from the nav; an Admin adds a legal entity, and each of its thirteen tabs opens with what goes there', async ({page}) => {
  await page.goto('/');
  // The Overview has finished streaming before the click, so it is the client-side navigation that is checked.
  await page.waitForLoadState('networkidle');
  await page.getByRole('navigation').first().getByRole('link', {name: 'CIMA', exact: true}).click();
  await expect(page).toHaveURL(/\/governance\/cima$/);
  await expect(page.getByRole('heading', {level: 1, name: 'CIMA'})).toBeVisible();
  await expect(page).toHaveTitle(/App Register/);
  await expectNoAxeViolations(page);

  await addEntity(page);
  // Overview: with nothing recorded, what is missing from the profile comes last, before the empty state ([101]); nothing
  // is filled in because the entity is in Cayman.
  await expect(page.getByRole('heading', {level: 2, name: '5 profile details are missing'})).toBeVisible();
  await expect(page.getByText('Investment fund (mutual) · America/Cayman · Your role: Tenant admin')).toBeVisible();
  await expect(emptyState(page, 'Nothing recorded for this entity yet')).toBeVisible();
  await expect(tabLink(page, 'Overview')).toHaveAttribute('aria-current', /.+/);
  await expectNoAxeViolations(page);

  for (const tab of TABS.slice(1)) {
    await tabLink(page, tab).click();
    if (EMPTY_TITLES[tab]) {
      await expect(emptyState(page, EMPTY_TITLES[tab])).toBeVisible();
    }
    await expect(tabLink(page, tab), tab).toHaveAttribute('aria-current', /.+/);
  }
  // Settings: the profile and the roles; Governance itself is still one click away.
  await expect(page).toHaveURL(/\/governance\/cima\/[0-9a-f-]+\/settings$/);
  await expect(page.getByRole('heading', {level: 2, name: 'Roles'})).toBeVisible();
  await expect(emptyState(page, 'Nobody holds a role yet')).toBeVisible();
  await expectNoAxeViolations(page);
  await page.getByRole('navigation').first().getByRole('link', {name: 'Governance', exact: true}).click();
  await expect(page.getByRole('heading', {level: 1, name: 'Governance'})).toBeVisible();
});

test('the CIMA tabs work by keyboard, an unknown tab is the 404 page, and every screen fits 360, 768 and 1280 px and passes axe', async ({page}) => {
  await addEntity(page);
  const overview = page.url();
  // The strip is one stop for Tab (the open tab); the arrow keys move along it and Enter opens the area.
  await tabLink(page, 'Overview').focus();
  await page.keyboard.press('ArrowRight');
  await expect(tabLink(page, 'Controls')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/controls$/);
  await expect(emptyState(page, EMPTY_TITLES.Controls)).toBeVisible();
  await tabLink(page, 'Controls').focus();
  await page.keyboard.press('ArrowRight');
  await expect(tabLink(page, 'Assets')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/assets$/);
  await expect(emptyState(page, 'No assets yet')).toBeVisible();

  await page.goto(`${overview}/not-a-tab`);
  await expect(page.getByRole('heading', {level: 1, name: 'Page not found'})).toBeVisible();

  for (const [path, shot] of [
    ['/governance/cima', 'cima-entities'],
    [overview, 'cima-entity-overview'],
    [`${overview}/settings`, 'cima-entity-settings'],
    [`${overview}/evidence`, 'cima-entity-evidence'],
  ]) {
    await page.setViewportSize({width: 360, height: 780});
    await page.goto(path);
    await expectNoHorizontalScroll(page);
    await expectNoAxeViolations(page);
    await captureAtAllWidths(page, shot);
  }
});
