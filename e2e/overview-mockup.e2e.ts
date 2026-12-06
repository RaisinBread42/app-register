import {randomUUID} from 'node:crypto';
import {expect, test, type Browser, type Page} from '@playwright/test';
import postgres from 'postgres';
import {E2E, VIEWPORTS} from './e2e-config';
import {freshWorkspaceAdmin, signedInSession} from './fresh-workspace';
import {expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';
import {todayRows} from './overview-helpers';

/**
 * [77] The Overview matches its approved mockup (docs/design/screens.md): the freshness line, the hero with what needs
 * you today and its queue, the calm state, Coming up and Portfolio side by side, and Recently. Each test makes its own
 * workspace (e2e/fresh-workspace.ts), so the counts are known. Fictional data only.
 */

/** The theme's brand purple and error colours, as the browser reports them (docs/design/tokens.md). */
const ACCENT = 'rgb(97, 44, 204)';
const ERROR_COLOURS = ['rgb(180, 42, 62)', 'rgb(196, 49, 74)', 'rgb(252, 232, 236)'];

const isoDay = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
const shortDay = (offsetDays: number) => new Intl.DateTimeFormat('en-GB', {day: 'numeric', month: 'short', timeZone: 'UTC'}).format(new Date(`${isoDay(offsetDays)}T00:00:00Z`));

async function workspace(browser: Browser) {
  const {page, token} = await signedInSession(browser, await freshWorkspaceAdmin());
  const headers = {authorization: `Bearer ${token}`};
  const post = async (path: string, data: unknown) => {
    const response = await page.request.post(path, {headers: {...headers, 'idempotency-key': randomUUID()}, data});
    expect(response.ok(), `${path} ${await response.text()}`).toBe(true);
    return response.json();
  };
  const owner = await post('/api/people', {name: 'Robin Mock', email: `robin.${randomUUID().slice(0, 8)}@example.test`});
  const addApp = async (name: string, extra: Record<string, unknown> = {}) => (await post('/api/apps', {name, kind: 'saas', ownerId: owner.person.id, ...extra})).app as {id: string};
  const addNotice = async (appId: string, category: string, severity: string, title: string) =>
    (await post('/api/notices', {category, severity, title, summary: `The supplier wrote: ${title}.`, appIds: [appId]})).notice as {matches: {id: string}[]};
  const setStatus = (matchId: string, data: Record<string, unknown>) => post(`/api/notice-matches/${matchId}/status`, data);
  /** One package whose last check answered `ago` (a Postgres interval) ago: the npm and OSV sources are then in use. */
  const addCheckedDependency = async (appId: string, ago: string) => {
    const sql = postgres(process.env.DATABASE_URL!, {max: 1, onnotice: () => {}});
    try {
      const [{workspace_id: workspaceId}] = await sql`select workspace_id from apps where id = ${appId}`;
      await sql`insert into app_dependencies (id, workspace_id, app_id, name, current_version, latest_version, checked_at) values (gen_random_uuid(), ${workspaceId}, ${appId}, 'left-pad', '1.3.0', '1.3.0', now() - ${ago}::interval)`;
    } finally {
      await sql.end();
    }
  };
  return {page, post, addApp, addNotice, setStatus, addCheckedDependency};
}

/**
 * The mockup's portfolio, in fictional names: a critical and a high notice, a notice deadline in 6 days, a renewal
 * that renews by itself in 26 days, an open medium notice that is not urgent, and one healthy application checked 4 min ago.
 */
async function mockupWorkspace(browser: Browser) {
  const ws = await workspace(browser);
  const harbour = await ws.addApp('Harbour Bookings');
  const ledgerline = await ws.addApp('Ledgerline');
  const payroll = await ws.addApp('Payroll Cloud', {noticeDeadline: isoDay(6)});
  const roomBooker = await ws.addApp('Room Booker');
  await ws.post(`/api/apps/${roomBooker.id}/contract`, {renewalDate: isoDay(26), isAutoRenew: true});
  const wiki = await ws.addApp('Staff Wiki');
  await ws.addCheckedDependency(wiki.id, '4 minutes');
  const critical = await ws.addNotice(harbour.id, 'licensing', 'critical', 'Licence ends with no renewal offer');
  await ws.addNotice(ledgerline.id, 'pricing', 'high', 'Per-seat price rises 8%');
  await ws.addNotice(ledgerline.id, 'pricing', 'medium', 'Invoice address changes');
  return {...ws, harbour, ledgerline, payroll, roomBooker, wiki, criticalMatch: critical.matches[0].id};
}

/** Texts of everything in main drawn in the theme's error colours. */
const redOn = (page: Page) =>
  page.evaluate((colours) => {
    const main = document.querySelector('main') ?? document.body;
    return [...main.querySelectorAll('*')]
      .filter((element) => colours.includes(getComputedStyle(element).color) || colours.includes(getComputedStyle(element).backgroundColor))
      .map((element) => element.textContent?.trim().slice(0, 40));
  }, ERROR_COLOURS);

/** The labels of the filled (primary) buttons and links in main. */
const primaries = (page: Page) =>
  page.evaluate((accent) => {
    const main = document.querySelector('main') ?? document.body;
    const filled = [...main.querySelectorAll('*')].filter((element) => element.getBoundingClientRect().height >= 20 && element.checkVisibility() && getComputedStyle(element).backgroundColor === accent);
    return [...new Set(filled.map((element) => element.closest('button, a')?.textContent?.trim() ?? element.tagName))];
  }, ACCENT);

test('AC1 header: "Checked 4 min ago · all 2 sources up to date", from the last time a source answered', async ({browser}) => {
  const {page} = await mockupWorkspace(browser);
  await page.goto('/');
  await expect(page.getByRole('heading', {level: 1, name: 'Overview'})).toBeVisible();
  await expect(page.getByText(/^Checked [45] min ago · all 2 sources up to date$/)).toBeVisible();
  await page.context().close();
});

test('AC2 hero: the count of what needs you today and what kind lead; the queue has a pill, title and application, why, source and one action each', async ({browser}) => {
  const {page, harbour, payroll, criticalMatch} = await mockupWorkspace(browser);
  await page.goto('/');
  const count = page.getByRole('heading', {level: 2, name: '3 need you today'});
  await expect(count).toBeVisible();
  await expect(page.getByText('1 licensing notice · 1 pricing change · 1 renewal decision', {exact: true})).toBeVisible();
  await expect(page.getByText('Most severe first · 0 handled this week', {exact: true})).toBeVisible();
  // Something critical: the count is in the error colour.
  expect(await count.locator('span').first().evaluate((element) => getComputedStyle(element).color)).toBe('rgb(180, 42, 62)');

  // Most severe first: critical, high, then the deadline due in 6 days; the open medium notice is not urgent.
  await expect(todayRows(page)).toHaveCount(3);
  const [first, second, third] = [todayRows(page).nth(0), todayRows(page).nth(1), todayRows(page).nth(2)];
  await expect(first).toContainText('Critical');
  await expect(first).toContainText('Licence ends with no renewal offer · Harbour Bookings');
  await expect(first).toContainText(/Entered by a person · found (just now|\d+ min ago)/);
  await expect(first.getByRole('link', {name: 'Harbour Bookings'})).toHaveAttribute('href', `/applications/${harbour.id}`);
  await expect(first.getByRole('link', {name: 'Review notice'})).toHaveAttribute('href', `/notices?notice=${criticalMatch}`);
  await expect(second).toContainText('High');
  await expect(second).toContainText('Per-seat price rises 8% · Ledgerline');
  // A deadline row: how soon instead of a severity, and "Record decision" on the application's Licences tab.
  await expect(third).toContainText('Due in 6 days');
  await expect(third).toContainText('Decide on renewal · Payroll Cloud');
  await expect(third).toContainText('Contract');
  await expect(third.getByRole('link', {name: 'Record decision'})).toHaveAttribute('href', `/applications/${payroll.id}?tab=licence`);

  // The first row's action is the page's only primary.
  expect(await primaries(page)).toEqual(['Review notice']);
  await expect(page.getByRole('link', {name: 'See all 4 open notices'})).toHaveAttribute('href', '/notices');
  // No separate "Needs attention" heading: the list is named for screen readers instead.
  await expect(page.getByRole('heading', {name: 'Needs attention'})).toHaveCount(0);
  await page.context().close();
});

test('AC3 actions: "Review notice" opens the notice, and "Record decision" opens the application\'s Licences tab', async ({browser}) => {
  const {page, criticalMatch, payroll} = await mockupWorkspace(browser);
  await page.goto('/');
  await todayRows(page).nth(0).getByRole('link', {name: 'Review notice'}).click();
  await expect(page).toHaveURL(new RegExp(`/notices\\?notice=${criticalMatch}$`));
  await expect(page.getByText('Licence ends with no renewal offer').first()).toBeVisible();

  await page.goto('/');
  await todayRows(page).nth(2).getByRole('link', {name: 'Record decision'}).click();
  await expect(page).toHaveURL(new RegExp(`/applications/${payroll.id}\\?tab=licence$`));
  await expect(page.getByRole('tab', {name: /^Licences/, selected: true})).toBeVisible();
  await page.context().close();
});

test('AC4 snoozed is counted and linked, handled this week and in review are counted, and the queue gets shorter', async ({browser}) => {
  const {page, harbour, addNotice, setStatus, criticalMatch} = await mockupWorkspace(browser);
  const snooze = await addNotice(harbour.id, 'licensing', 'high', 'Licence audit requested');
  const handle = await addNotice(harbour.id, 'pricing', 'high', 'Support fee rises');
  await setStatus(snooze.matches[0].id, {status: 'snoozed', snoozedUntil: isoDay(30), note: 'Vendor reply due'});
  await setStatus(handle.matches[0].id, {status: 'handled', note: 'Budget approved'});
  await setStatus(criticalMatch, {status: 'reviewing'});

  await page.goto('/');
  await expect(page.getByRole('heading', {level: 2, name: '3 need you today'})).toBeVisible();
  await expect(page.getByText('Most severe first · 1 in review · 1 handled this week', {exact: true})).toBeVisible();
  await expect(todayRows(page).nth(0)).toContainText('· Reviewing');
  await page.getByRole('link', {name: '1 snoozed'}).click();
  await expect(page).toHaveURL(/\/notices\?status=snoozed$/);
  await page.context().close();
});

test('AC5 calm: nothing needs you today says so, with the next date and the open notices to look at; nothing red and no primary', async ({browser}) => {
  const {page, addApp, addNotice, addCheckedDependency} = await workspace(browser);
  const wiki = await addApp('Quiet Wiki');
  await addCheckedDependency(wiki.id, '10 minutes');
  await addNotice(wiki.id, 'pricing', 'low', 'Invoice address changes');
  await addApp('Room Booker', {renewalDate: isoDay(20)});

  await page.goto('/');
  await expect(page.getByRole('heading', {level: 2, name: 'Nothing needs you today'})).toBeVisible();
  await expect(page.getByText(`Next due: Room Booker renewal on ${shortDay(20)} ${isoDay(20).slice(0, 4)}.`, {exact: true})).toBeVisible();
  await expect(page.getByRole('link', {name: '1 open notice to look at'})).toHaveAttribute('href', '/notices');
  await expect(page.getByRole('list', {name: 'Needs you today'})).toHaveCount(0);
  expect(await redOn(page), 'nothing is red on a calm Overview').toEqual([]);
  expect(await primaries(page), 'nothing to act on, nothing primary').toEqual([]);
  await expectNoAxeViolations(page);
  await page.context().close();
});

test('AC6 out of date: the header says how many sources are out of date, linked to Settings › Sources, and the warning stays below the hero', async ({browser}) => {
  const {page, addApp, addCheckedDependency} = await workspace(browser);
  const wiki = await addApp('Quiet Wiki');
  await addCheckedDependency(wiki.id, '3 days');

  await page.goto('/');
  await expect(page.getByText('Checked 3 days ago · 2 of 2 sources out of date', {exact: true})).toBeVisible();
  await expect(page.getByRole('link', {name: '2 of 2 sources out of date'})).toHaveAttribute('href', '/settings?section=sources');
  const hero = page.getByRole('heading', {level: 2, name: 'Nothing needs you today, but some data is out of date'});
  const banner = page.getByText('2 sources are out of date', {exact: true});
  await expect(hero).toBeVisible();
  await expect(banner).toBeVisible();
  expect((await hero.boundingBox())!.y, 'the warning sits below the hero').toBeLessThan((await banner.boundingBox())!.y);
  await page.context().close();
});

test('AC7 Coming up: the next 30 days, a passed deadline with no decision first, a pill within 14 days and plain text later', async ({browser}) => {
  const {page, addApp} = await mockupWorkspace(browser);
  await addApp('Fabrikam CRM', {noticeDeadline: isoDay(-3)});
  await page.goto('/');
  const card = page.getByRole('heading', {level: 2, name: 'Coming up'}).locator('xpath=ancestor::*[3]');
  await expect(card.getByText('Next 30 days', {exact: true})).toBeVisible();
  const rows = page.getByRole('list', {name: 'Coming up'}).getByRole('listitem');
  await expect(rows).toHaveText([
    new RegExp(`^${shortDay(-3)}\\s*Fabrikam CRM · notice deadline\\s*Passed with no decision$`),
    new RegExp(`^${shortDay(6)}\\s*Payroll Cloud · notice deadline\\s*in 6 days$`),
    new RegExp(`^${shortDay(26)}\\s*Room Booker · renewal, auto-renews\\s*in 26 days$`),
  ]);
  await expect(rows.nth(0).locator('[data-variant="error"]')).toHaveText('Passed with no decision');
  await expect(rows.nth(1).locator('[data-variant="warning"]')).toHaveText('in 6 days');
  await expect(rows.nth(2).locator('[data-variant]')).toHaveCount(0);
  // The passed deadline's notice needs you today too, with its "Passed" pill.
  await expect(page.getByRole('heading', {level: 2, name: '4 need you today'})).toBeVisible();
  await expect(todayRows(page).filter({hasText: 'Fabrikam CRM'})).toContainText('Passed');
  await page.context().close();
});

test('AC8 Portfolio and Recently: three quiet figures in the Applications list\'s groups, a footnote from the real sources, and the latest events ending in a time', async ({browser}) => {
  const {page} = await mockupWorkspace(browser);
  await page.goto('/');
  const portfolio = page.getByRole('heading', {level: 2, name: 'Portfolio'}).locator('xpath=ancestor::*[2]');
  await expect(portfolio.getByRole('link', {name: 'Open Applications'})).toHaveAttribute('href', '/applications');
  // Healthy: Staff Wiki; need attention: the three with open notices; not monitored: Room Booker (nothing checked).
  await expect(portfolio).toContainText(/1\s*Healthy\s*3\s*Need attention\s*1\s*Not monitored/);
  // [116] Figma colours the figure, not its word: the healthy count is in the success colour.
  await expect(portfolio.getByText('Healthy', {exact: true}).locator('xpath=preceding-sibling::*[1]')).toHaveCSS('color', 'rgb(19, 112, 63)');
  await expect(portfolio.getByText('5 applications · npm registry and OSV.dev checked in the last hour', {exact: true})).toBeVisible();

  // [116] Each event is a row: what happened, then how long ago on its own line (Figma "Recent activity").
  const lines = await page.getByRole('list', {name: 'Recently'}).getByRole('listitem').allInnerTexts();
  expect(lines.length, 'the latest few events').toBeGreaterThan(1);
  for (const line of lines) expect(line).toMatch(/\S\n+(just now|\d+ min ago)$/);
  await page.context().close();
});

test('AC9 at 360, 768 and 1280 px: no sideways scroll, axe clean, exactly one primary', async ({browser}) => {
  const {page} = await mockupWorkspace(browser);
  await page.goto('/');
  await expect(todayRows(page)).toHaveCount(3);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize({width: viewport.width, height: viewport.height});
    await page.waitForLoadState('networkidle');
    await expectNoHorizontalScroll(page);
    await expectNoAxeViolations(page);
    expect(await primaries(page), `${viewport.width} px`).toEqual(['Review notice']);
    await page.screenshot({path: `${E2E.screenshotsDir}/overview-mockup-${viewport.width}.png`, fullPage: true});
  }
  await page.context().close();
});

