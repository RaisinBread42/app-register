import {randomUUID} from 'node:crypto';
import {expect, test, type Browser, type Locator, type Page} from '@playwright/test';
import postgres from 'postgres';
import {VIEWPORTS} from './e2e-config';
import {freshWorkspaceAdmin, signedInSession} from './fresh-workspace';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';
import {THEME} from './theme-colours';

/**
 * [78] Governance, redesigned to its question "Are we on top of ownership and reviews?" (docs/design/screens.md): the
 * hero first (the count that needs a decision, the items by owner, "No owner" first), then the board's summary and
 * figures, then the reports and exports, quiet. The seeded workspace is read only here; the calm, empty and demo states
 * get a workspace of their own (e2e/fresh-workspace.ts). Failed to load is covered by governance-states.test.ts, as a
 * page cannot make the API fail on demand. AC5 is the existing Governance suites, rewritten where the layout moved.
 * Fictional data only.
 */

/** The theme's colours as the browser reports them, read from the built theme (theme-colours.ts). */
const ACCENT = THEME.accent;
const TEXT_ERROR = THEME.textError;

const colour = (locator: Locator) => locator.evaluate((element) => getComputedStyle(element).color);
/** Visible, button-sized things filled with the accent, traced to their control (the [69] AC2 method). */
const primaries = (page: Page) =>
  page.evaluate((accent) => {
    const main = document.querySelector('main, [role="main"]') ?? document.body;
    const filled = [...main.querySelectorAll('*')].filter((element) => {
      const box = element.getBoundingClientRect();
      return box.height >= 20 && element.checkVisibility() && getComputedStyle(element).backgroundColor === accent;
    });
    return [...new Set(filled.map((element) => element.closest('button, a')?.textContent?.trim() ?? element.tagName))];
  }, ACCENT);
const heroHeading = (page: Page) => page.getByRole('heading', {level: 2, name: /^\d+ needs? a decision$/});
/** The hero's owner groups: each a list named by its header, "Owner · count". */
const groups = (page: Page) => page.getByRole('list', {name: /^.+ · \d+$/});
const heroRows = (page: Page) => groups(page).getByRole('listitem');

/** A workspace of its own with one Admin, and a way to call the API as them. */
async function ownWorkspace(browser: Browser) {
  const email = await freshWorkspaceAdmin();
  const {page, token} = await signedInSession(browser, email);
  const post = async (path: string, data: unknown) => {
    const response = await page.request.post(path, {headers: {authorization: `Bearer ${token}`, 'idempotency-key': randomUUID()}, data});
    expect(response.ok(), `${path} ${await response.text()}`).toBe(true);
    return response.json();
  };
  return {page, email, post};
}

test('AC1 the hero comes first: the count that needs a decision in the display style, and those items grouped by owner, "No owner" first and loudest; each row has its reason in words and one next step', async ({page}) => {
  await page.goto('/governance');
  await expect(page.getByRole('heading', {level: 1, name: 'Governance'})).toBeVisible();
  const hero = heroHeading(page);
  expect(await page.getByRole('heading', {level: 2}).first().innerText(), 'the hero is the first section').toMatch(/need/);
  const total = Number((await hero.innerText()).match(/\d+/)![0]);

  const names = await groups(page).evaluateAll((lists) => lists.map((list) => list.getAttribute('aria-labelledby') && document.getElementById(list.getAttribute('aria-labelledby')!)?.textContent));
  expect(names[0], 'the seeded leaver makes a "No owner" group, and it comes first').toMatch(/^No owner · \d+$/);
  let counted = 0;
  for (const name of names) {
    const list = page.getByRole('list', {name: name!, exact: true});
    const shown = await list.getByRole('listitem').count();
    expect(name, 'each group says how many it holds').toBe(`${name!.split(' · ')[0]} · ${shown}`);
    counted += shown;
  }
  expect(counted, 'the count is every item in the groups').toBe(total);
  expect(await colour(page.getByText(names[0]!, {exact: true})), '"No owner" is in the error colour').toBe(TEXT_ERROR);
  expect(await colour(hero.getByText(String(total), {exact: true})), 'with no owner or a passed date, the count is red').toBe(TEXT_ERROR);

  const rows = heroRows(page);
  for (let index = 0; index < (await rows.count()); index++) {
    const row = rows.nth(index);
    await expect(row.locator('[data-variant]').first(), 'a reason badge with its word').toHaveText(/\w+/);
    await expect(row.getByRole('link', {name: /^(Choose|Assign|Record|Review)/}), 'one next step').toHaveCount(1);
  }
  await expect(page.getByRole('listitem').filter({hasText: 'Inkpad CRM'}).first()).toContainText(/Casey Morgan is no longer active/);
});

test('AC2 the board summary and figures come second; reports and exports come last and quiet (no primary, secondary heading), with score history beside the health figures', async ({page}) => {
  await page.goto('/governance');
  await expect(heroHeading(page)).toBeVisible();
  const headings = await page.getByRole('heading', {level: 2}).allInnerTexts();
  expect(headings.slice(1)).toEqual(['Executive summary', 'Portfolio health', 'Outstanding risk', 'Owners', 'Coming up', 'Reports and exports']);
  const reports = page.getByRole('heading', {level: 2, name: 'Reports and exports'});
  expect(await colour(reports), 'the reports heading is quiet').not.toBe(await colour(page.getByRole('heading', {level: 2, name: 'Executive summary'})));
  const exports = await primaries(page);
  for (const label of ['Export PDF', 'Portfolio CSV', 'History: what changed, and who did it']) {
    expect(exports, `${label} is not primary`).not.toContain(label);
  }
  const [summaryBox, reportsBox] = [await page.getByRole('heading', {name: 'Executive summary'}).boundingBox(), await reports.boundingBox()];
  expect(summaryBox!.y).toBeGreaterThan((await heroHeading(page).boundingBox())!.y);
  expect(reportsBox!.y).toBeGreaterThan((await page.getByRole('heading', {name: 'Coming up'}).boundingBox())!.y);
  await page.getByRole('link', {name: 'Score history'}).click();
  await expect(page).toHaveURL(/\/governance\/history\?change=score/);
});

test('AC3 the numbers and links stay: the hero counts each gap as the summary does, rows link to the app or notice as before, and the exports keep their routes', async ({page}) => {
  await page.goto('/governance');
  const summary = await page.getByRole('heading', {name: 'Executive summary'}).locator('xpath=..').innerText();
  const said = summary.match(/(\d+) without an active backup owner, (\d+) whose owner is no longer active/);
  expect(said, 'the seeded workspace has ownership gaps').not.toBeNull();
  const hero = heroHeading(page).locator('xpath=../..');
  await expect(hero.getByText(`${said![1]} without an active backup owner`, {exact: true})).toBeVisible();
  await expect(hero.getByText(`${said![2]} with an owner no longer active`, {exact: true})).toBeVisible();
  expect(await heroRows(page).filter({hasText: /No backup owner|Backup owner .+ is no longer active/}).count()).toBe(Number(said![1]));

  const links = await heroRows(page)
    .getByRole('link')
    .evaluateAll((nodes) => nodes.map((node) => ({text: node.textContent ?? '', href: node.getAttribute('href') ?? ''})));
  const titles = links.filter((link) => !/^(Choose|Assign|Record|Review)/.test(link.text));
  expect(titles.length, 'every row has its title link').toBe(await heroRows(page).count());
  expect(titles.filter((link) => !/^\/(applications\/[^/?]+|notices\?notice=[^&]+)$/.test(link.href)), 'each title links to its app or notice').toEqual([]);
  const owner = page.getByRole('heading', {name: /^Open notices by owner/}).locator('xpath=..').getByRole('link').first();
  await expect(owner).toHaveAttribute('href', /^\/applications\?owner=/);
  await expect(page.getByRole('link', {name: 'History: what changed, and who did it'})).toHaveAttribute('href', '/governance/history');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', {name: 'Portfolio CSV'}).click()]);
  expect(download.suggestedFilename()).toMatch(/^portfolio-\d{4}-\d{2}-\d{2}\.csv$/);
});

test('AC4 one primary action; calm, empty and demo states in words; axe clean with no sideways scroll at 360, 768 and 1280', async ({page, browser}) => {
  await page.goto('/governance');
  await expect(heroRows(page).first()).toBeVisible();
  expect(await primaries(page), 'the first next step is the one primary').toEqual([await heroRows(page).first().getByRole('link', {name: /^(Choose|Assign|Record|Review)/}).innerText()]);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize({width: viewport.width, height: viewport.height});
    await page.goto('/governance');
    await expect(heroHeading(page)).toBeVisible();
    await expectNoHorizontalScroll(page);
    await expectNoAxeViolations(page);
  }
  await captureAtAllWidths(page, 'governance-mockup');

  // Empty (first run): nothing registered says so, and points to Applications.
  const own = await ownWorkspace(browser);
  await own.page.goto('/governance');
  await expect(own.page.getByText('Nothing to report yet')).toBeVisible();
  await expect(own.page.getByText('No applications are registered yet.')).toBeVisible();
  await expectNoAxeViolations(own.page);
  await captureAtAllWidths(own.page, 'governance-mockup-empty');

  // Calm: an owner and a backup owner, both active, and nothing open.
  const owner = await own.post('/api/people', {name: 'Avery Owner', email: `avery.${randomUUID().slice(0, 8)}@example.test`});
  const backup = await own.post('/api/people', {name: 'Blake Backup', email: `blake.${randomUUID().slice(0, 8)}@example.test`});
  await own.post('/api/apps', {name: 'Harbour Bookings', kind: 'in_house', ownerId: owner.person.id, backupOwnerId: backup.person.id});
  await own.page.goto('/governance');
  const calm = own.page.getByRole('heading', {level: 2, name: 'Nothing needs a decision'});
  await expect(calm).toBeVisible();
  expect(await primaries(own.page), 'calm: no primary').toEqual([]);
  expect(await own.page.locator('main [data-variant="error"]').count(), 'calm: nothing red').toBe(0);
  await expectNoAxeViolations(own.page);
  await captureAtAllWidths(own.page, 'governance-mockup-calm');

  // Demo data: the portfolio CSV is left out, and the page says so.
  const sql = postgres(process.env.DATABASE_URL!, {max: 1, onnotice: () => {}});
  try {
    await sql`update workspaces set demo_loaded_at = now() where id = (select m.workspace_id from memberships m join users u on u.id = m.user_id where u.email = ${own.email})`;
  } finally {
    await sql.end();
  }
  await own.page.goto('/governance');
  await expect(own.page.getByText('Portfolio CSV is left out while demo data is loaded.')).toBeVisible();
  await expect(own.page.getByRole('button', {name: 'Portfolio CSV'})).toHaveCount(0);
  await expectNoAxeViolations(own.page);
  await own.page.context().close();
});
