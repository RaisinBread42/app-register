/**
 * Adversarial e2e for [69] Applications redesign (groups, view switch, one primary). Each test makes its own
 * workspace (e2e/fresh-workspace.ts), so the run's seeded workspace is untouched. Fictional data only. Left
 * uncommitted on purpose: a failure is a finding.
 */
import {randomUUID} from 'node:crypto';
import {expect, test, type Page} from '@playwright/test';
import postgres from 'postgres';
import {freshWorkspaceAdmin, signedInSession} from './fresh-workspace';
import {expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';
import {THEME} from './theme-colours';

/** The theme's colours as the browser reports them, read from the built theme (theme-colours.ts). */
const ACCENT = THEME.accent;

async function workspace(browser: Parameters<typeof signedInSession>[0]) {
  const {page, token} = await signedInSession(browser, await freshWorkspaceAdmin());
  const post = async (path: string, data: unknown) => {
    const response = await page.request.post(path, {headers: {authorization: `Bearer ${token}`, 'idempotency-key': randomUUID()}, data});
    expect(response.ok(), `${path} ${await response.text()}`).toBe(true);
    return response.json();
  };
  const get = async (path: string) => (await page.request.get(path, {headers: {authorization: `Bearer ${token}`}})).json();
  const owner = await post('/api/people', {name: 'Robin Calm', email: `robin.${randomUUID().slice(0, 8)}@example.test`});
  const ownerId = owner.person.id as string;
  const addApp = async (name: string, extra: Record<string, unknown> = {}) => (await post('/api/apps', {name, kind: 'in_house', ownerId, ...extra})).app as {id: string};
  return {page, post, get, addApp};
}

/** A checked npm dependency, straight in the throwaway database: equal versions score 100, a major behind costs 3. */
async function addCheckedDependency(appId: string, name: string, current: string, latest: string) {
  const sql = postgres(process.env.DATABASE_URL!, {max: 1, onnotice: () => {}});
  try {
    const [{workspace_id: workspaceId}] = await sql`select workspace_id from apps where id = ${appId}`;
    await sql`insert into app_dependencies (id, workspace_id, app_id, name, current_version, latest_version, checked_at) values (gen_random_uuid(), ${workspaceId}, ${appId}, ${name}, ${current}, ${latest}, now())`;
  } finally {
    await sql.end();
  }
}

/** A low-severity pricing notice a person entered: it is open, and costs only 2 points. */
const lowNotice = (post: (path: string, data: unknown) => Promise<unknown>, appId: string, title: string) =>
  post('/api/notices', {category: 'pricing', severity: 'low', title, summary: 'The supplier wrote that a fee changes.', appIds: [appId]});

const appRow = (page: Page, name: string) => page.getByRole('table', {name: 'Applications'}).locator('tbody tr').filter({has: page.getByRole('link', {name, exact: true})});
/** The list has rendered (not the streamed "Loading…" fallback): its "Showing N of M applications" line is on screen. */
/** [117] The foot's live region: the count, then the order it is sorted in. */
const listShown = (page: Page) => expect(page.getByRole('status').filter({hasText: /^Showing \d+ of \d+ applications? Sorted by /})).toBeVisible();
const appRows = (page: Page) => page.getByRole('table', {name: 'Applications'}).locator('tbody tr').filter({has: page.getByRole('link')});

/** Visible, button-sized things filled with the accent, traced to their control (the AC2 test's method). */
const primaries = (page: Page) =>
  page.evaluate((accent) => {
    // [115] The shell's content is AppShell's role="main" region; the side nav (and its brand tile) is outside it.
    const main = document.querySelector('main, [role="main"]') ?? document.body;
    const filled = [...main.querySelectorAll('*')].filter((element) => {
      const box = element.getBoundingClientRect();
      return box.height >= 20 && element.checkVisibility() && getComputedStyle(element).backgroundColor === accent;
    });
    return [...new Set(filled.map((element) => element.closest('button, a')?.textContent?.trim() ?? element.tagName))];
  }, ACCENT);

test('ADV69-E1 screen readers hear each group toggle by the group\'s own name, not an internal key', async ({browser}) => {
  const {page, post, addApp} = await workspace(browser);
  const healthy = await addApp('Ledger Lite');
  await addCheckedDependency(healthy.id, 'left-pad', '1.3.0', '1.3.0');
  const priced = await addApp('Portal Zeta');
  await addCheckedDependency(priced.id, 'left-pad', '1.3.0', '1.3.0');
  await lowNotice(post, priced.id, 'Support fee rises');
  await addApp('Rota Planner');

  await page.goto('/applications');
  await expect(page.getByText(/^Need attention · 1$/)).toBeVisible();
  await expect(page.getByText(/^Looking good · 1$/)).toBeVisible();
  await expect(page.getByText(/^Not monitored · 1$/)).toBeVisible();
  const toggles = page.getByRole('table', {name: 'Applications'}).getByRole('button', {name: /^(Collapse|Expand) group /});
  await expect(toggles).toHaveCount(3);
  const names = await toggles.evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')));
  // Decided in [69]: Not monitored comes before Looking good, so an unchecked app never ranks below a healthy one ([23]).
  expect(names, 'each toggle names the group the user sees').toEqual(['Collapse group Need attention', 'Collapse group Not monitored', 'Collapse group Looking good']);
  await page.context().close();
});

test('ADV69-E2 the Needs attention view with nothing needing attention says so in words (brand.md: "Nothing needs attention"), not "No applications match these filters"', async ({browser}) => {
  const {page, addApp} = await workspace(browser);
  const healthy = await addApp('Ledger Lite');
  await addCheckedDependency(healthy.id, 'left-pad', '1.3.0', '1.3.0');

  await page.goto('/applications');
  await expect(page.getByText(/^Looking good · 1$/), 'precondition: the one app is healthy').toBeVisible();
  await page.getByRole('tab', {name: /^Needs attention/}).click();
  await expect(page).toHaveURL(/attention=1/);
  await listShown(page);
  await expect(page.getByText('Nothing needs attention', {exact: true})).toBeVisible();
  await expect(page.getByText('No applications match these filters')).toHaveCount(0);
  await page.context().close();
});

test('ADV69-E3 the header says "1 active · 1 needs attention" for one app, as the Overview words the same count', async ({browser}) => {
  const {page, post, addApp} = await workspace(browser);
  const app = await addApp('Portal Zeta');
  await addCheckedDependency(app.id, 'left-pad', '1.3.0', '1.3.0');
  await lowNotice(post, app.id, 'Support fee rises');

  await page.goto('/applications');
  await expect(page.getByText(/^Need attention · 1$/), 'precondition: the app needs attention').toBeVisible();
  // [77] The header goes on to say when sources last answered ("· checked 4 min ago").
  await expect(page.getByText(/^1 active · 1 needs attention · /)).toBeVisible();
  await page.context().close();
});

test('ADV69-E4 once where it runs is recorded, the row stops telling the user to "Add where it runs"', async ({browser}) => {
  const {page, post, get, addApp} = await workspace(browser);
  const app = await addApp('File Vault');
  await post(`/api/apps/${app.id}/hosting`, {provider: 'On-premises', service: 'File server'});
  const {app: detail} = await get(`/api/apps/${app.id}`);
  expect(detail.hosting, 'precondition: where it runs is recorded').toHaveLength(1);

  await page.goto('/applications');
  const row = appRow(page, 'File Vault');
  await expect(row.getByText('Add where it runs to start checks'), 'the next step names something already done').toHaveCount(0);
  await page.context().close();
});

test('ADV69-E5 the Not monitored view shows every app nothing has scored yet, its tab counts those rows, and one with an open notice sits under Need attention', async ({browser}) => {
  const {page, post, get, addApp} = await workspace(browser);
  await addApp('Rota Planner');
  const priced = await addApp('Portal Zeta');
  await lowNotice(post, priced.id, 'Support fee rises');
  const {app: detail} = await get(`/api/apps/${priced.id}`);
  expect(detail.health.score, 'precondition: no source checks Portal Zeta, so it has no score').toBeNull();

  await page.goto('/applications');
  await page.getByRole('tab', {name: /^Not monitored/}).click();
  await expect(page).toHaveURL(/health=not_monitored/);
  const tabName = await page.getByRole('tab', {name: /^Not monitored/}).innerText();
  // Decided in [69]: the tab is the "nothing scored yet" filter (Governance links to it); the groups still say what to do.
  expect(tabName.replace(/\s+/g, ' ')).toMatch(/^Not monitored 2$/);
  await expect(appRows(page)).toHaveCount(2);
  await expect(page.getByText(/^Need attention · 1$/)).toBeVisible();
  await expect(page.getByText(/^Not monitored · 1$/)).toBeVisible();
  await page.context().close();
});

test('ADV69-E6 a group collapsed on All stays usable: picking the Needs attention view shows its applications', async ({browser}) => {
  const {page, post, addApp} = await workspace(browser);
  const priced = await addApp('Portal Zeta');
  await addCheckedDependency(priced.id, 'left-pad', '1.3.0', '1.3.0');
  await lowNotice(post, priced.id, 'Support fee rises');
  await addApp('Rota Planner');

  await page.goto('/applications');
  await page.getByRole('button', {name: /^Collapse group /}).first().click();
  await expect(appRow(page, 'Portal Zeta'), 'precondition: the Need attention group is collapsed').toHaveCount(0);
  await page.getByRole('tab', {name: /^Needs attention/}).click();
  await expect(page).toHaveURL(/attention=1/);
  await expect(appRow(page, 'Portal Zeta'), 'the Needs attention view shows the app that needs attention').toHaveCount(1);
  await page.context().close();
});

test('ADV69-E7 exactly one primary button in every state: empty workspace, all archived, the Archived view, an empty Needs attention view, and at 360 px', async ({browser}) => {
  const {page, post, addApp} = await workspace(browser);
  await page.goto('/applications');
  await expect(page.getByText('No applications yet')).toBeVisible();
  expect(await primaries(page), 'empty workspace').toEqual(['Add application']);

  const archived = await addApp('Old Intranet');
  await post(`/api/apps/${archived.id}/archive`, {});
  await page.goto('/applications');
  await expect(page.getByText('No active applications')).toBeVisible();
  expect(await primaries(page), 'every app archived').toEqual(['Add application']);

  const healthy = await addApp('Ledger Lite');
  await addCheckedDependency(healthy.id, 'left-pad', '1.3.0', '1.3.0');
  await page.goto('/applications?attention=1');
  await listShown(page);
  await expect(appRows(page)).toHaveCount(0);
  expect(await primaries(page), 'empty Needs attention view').toEqual(['Add application']);

  await page.goto('/applications?state=archived');
  await expect(page.getByRole('table', {name: 'Archived applications'})).toBeVisible();
  expect(await primaries(page), 'Archived view').toEqual(['Add application']);

  await page.setViewportSize({width: 360, height: 780});
  for (const url of ['/applications', '/applications?attention=1', '/applications?state=archived', '/applications?health=not_monitored']) {
    await page.goto(url);
    await expect(page.getByRole('tablist', {name: 'Applications view'})).toBeVisible();
    await expect(page.getByRole('button', {name: 'Add application', exact: true})).toBeVisible();
    expect(await primaries(page), `360 px ${url}`).toEqual(['Add application']);
    await expectNoHorizontalScroll(page);
    await expectNoAxeViolations(page);
  }
  await page.context().close();
});

test('ADV69-E8 keyboard: the arrow keys and Enter pick a view (kept in the URL), and Enter on a group toggle collapses it with focus kept', async ({browser}) => {
  // [117] The view switch is tabs (a tablist, All first as in the Figma frame): the arrow keys move the focus, Enter picks.
  const {page, post, addApp} = await workspace(browser);
  const priced = await addApp('Portal Zeta');
  await addCheckedDependency(priced.id, 'left-pad', '1.3.0', '1.3.0');
  await lowNotice(post, priced.id, 'Support fee rises');
  await addApp('Rota Planner');

  await page.goto('/applications');
  await page.getByRole('tab', {name: /^All/, selected: true}).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', {name: /^Needs attention/})).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/attention=1/);
  await expect(page.getByRole('tab', {name: /^Needs attention/, selected: true})).toBeVisible();
  await expect(appRow(page, 'Rota Planner')).toHaveCount(0);

  const toggle = page.getByRole('button', {name: /^Collapse group /}).first();
  await toggle.focus();
  await page.keyboard.press('Enter');
  const expandToggle = page.getByRole('button', {name: /^Expand group /}).first();
  await expect(expandToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(expandToggle).toBeFocused();
  await expect(appRow(page, 'Portal Zeta')).toHaveCount(0);
  await page.context().close();
});

test('ADV69-E9 Back from an app, and the detail page\'s breadcrumb "Applications" link, return to the Needs attention view', async ({browser}) => {
  const {page, post, addApp} = await workspace(browser);
  const priced = await addApp('Portal Zeta');
  await addCheckedDependency(priced.id, 'left-pad', '1.3.0', '1.3.0');
  await lowNotice(post, priced.id, 'Support fee rises');
  await addApp('Rota Planner');

  await page.goto('/applications');
  await page.getByRole('tab', {name: /^Needs attention/}).click();
  await expect(page).toHaveURL(/attention=1/);
  await page.getByRole('link', {name: 'Portal Zeta', exact: true}).click();
  await expect(page.getByRole('heading', {level: 1, name: 'Portal Zeta'})).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('tab', {name: /^Needs attention/, selected: true})).toBeVisible();
  await expect(appRow(page, 'Rota Planner')).toHaveCount(0);

  await page.getByRole('link', {name: 'Portal Zeta', exact: true}).click();
  // [77] The breadcrumb's "Applications" replaced the "All applications" link.
  await page.getByRole('navigation', {name: 'Breadcrumb'}).getByRole('link', {name: 'Applications'}).click();
  await expect(page).toHaveURL(/attention=1/);
  await expect(page.getByRole('tab', {name: /^Needs attention/, selected: true})).toBeVisible();
  await page.context().close();
});

test('ADV69-E11 [23] ADV23-E7\'s rule holds for the groups: an app whose dependency check failed is not filed under "Not monitored"', async ({browser}) => {
  const {page, post, addApp} = await workspace(browser);
  const app = await addApp('Payroll Bridge');
  // The same set-up as ADV23-E7: a recorded dependency whose check fails (outside sources are blocked in e2e).
  await post(`/api/apps/${app.id}/dependencies`, {name: 'left-pad', currentVersion: '1.3.0'});
  await page.goto('/applications');
  const row = appRow(page, 'Payroll Bridge');
  await expect(row.getByText('Check failed').first(), 'precondition: the row says the check failed').toBeVisible();
  await expect(page.getByText(/^Not monitored · \d+$/), 'its group header calls it "Not monitored"').toHaveCount(0);
  await page.context().close();
});

test('ADV69-E12 "Needs attention" means one set of apps on this page: the header counts the Needs attention view\'s rows, and the score-only Health filter has its own name', async ({browser}) => {
  const {page, post, addApp} = await workspace(browser);
  const priced = await addApp('Portal Zeta');
  await addCheckedDependency(priced.id, 'left-pad', '1.3.0', '1.3.0');
  await lowNotice(post, priced.id, 'Support fee rises');
  const healthy = await addApp('Ledger Lite');
  await addCheckedDependency(healthy.id, 'left-pad', '1.3.0', '1.3.0');

  await page.goto('/applications');
  const header = await page.getByText(/^\d+ active · \d+ needs? attention · /).innerText();
  await page.goto('/applications?attention=1');
  await listShown(page);
  const tabRows = await appRows(page).count();
  await page.goto('/applications?health=attention');
  await listShown(page);
  const filterRows = await appRows(page).count();
  // Decided in [69]: the Health filter counts scores only, so it is named "Low or stale score", not "Needs attention".
  expect(Number(/(\d+) needs? attention · /.exec(header)![1]), 'the header counts the Needs attention view').toBe(tabRows);
  await expect(page.getByRole('combobox', {name: 'Health'})).toHaveText(/Low or stale score/);
  expect(filterRows).toBeLessThanOrEqual(tabRows);
  await page.context().close();
});

test('ADV69-E13 the view switch points at the list it controls, and that list is named for screen readers', async ({browser}) => {
  // [117] Tabs again, as the Figma frame shows: each tab's aria-controls names the list, a labelled tab panel.
  const {page, addApp} = await workspace(browser);
  await addApp('Rota Planner');
  await page.goto('/applications');
  const controls = await page.getByRole('tab', {name: /^All/, selected: true}).getAttribute('aria-controls');
  const panel = page.locator(`[id="${controls}"]`);
  await expect(panel, 'precondition: the tab points at the list').toHaveCount(1);
  await expect(panel).toHaveAttribute('role', 'tabpanel');
  await expect(panel).toHaveAttribute('aria-label', 'Applications list');
  await page.context().close();
});

test('ADV69-E10 the AI agent guide is quiet: no fill and no outline of its own, beside the one primary button', async ({browser}) => {
  const {page, addApp} = await workspace(browser);
  await addApp('Rota Planner');
  await page.goto('/applications');
  await expect(page.getByRole('button', {name: 'Add application', exact: true})).toBeVisible();
  // Decided in [69]: quiet, so the [59] tooltip and download keep working; [77] a link-style button, as the mockup shows.
  const guide = page.getByRole('button', {name: 'AI agent guide', exact: true});
  const look = await guide.evaluate((element) => {
    const filled = [element, ...element.querySelectorAll('*')].some((node) => !['rgba(0, 0, 0, 0)', 'transparent'].includes(getComputedStyle(node).backgroundColor));
    return {filled, border: getComputedStyle(element).borderTopWidth};
  });
  expect(look.filled, 'no fill').toBe(false);
  expect(look.border, 'no outline').toBe('0px');
  await page.context().close();
});
