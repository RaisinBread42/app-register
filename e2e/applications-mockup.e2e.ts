import {randomUUID} from 'node:crypto';
import {expect, test, type Locator, type Page} from '@playwright/test';
import postgres from 'postgres';
import {VIEWPORTS} from './e2e-config';
import {freshWorkspaceAdmin, signedInSession} from './fresh-workspace';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';
import {THEME, tokenRgb} from './theme-colours';

/**
 * [77] Applications matches its approved mockup; [117] rebuilt to the Figma "Recommended" frame (30:2598 light): the
 * header's counts and freshness on one quiet line, a quiet AI agent guide, Import CSV and the one primary Add
 * application; the view switch as tabs with counts beside the search; the filter row of secondary controls on the
 * page; the flat inventory row (status dot and word, issue, health, owner, next date, chevron); group headers with
 * their dots; the foot. Each test makes its own workspace (e2e/fresh-workspace.ts), so the counts are exact.
 * Fictional data only.
 */

/** The theme's colours as the browser reports them, read from the built theme (theme-colours.ts). */
const ACCENT = THEME.accent;
const TEXT_ACCENT = THEME.textAccent;
const TEXT_PRIMARY = THEME.textPrimary;
const TEXT_SECONDARY = tokenRgb('--color-text-secondary');
const TEXT_WARNING = THEME.textWarning;
const TEXT_ERROR = THEME.textError;
const TEXT_SUCCESS = THEME.textSuccess;
const MUTED = THEME.backgroundMuted;

/** A UTC date `days` from today, as the API takes dates. */
const isoDay = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/** A checked npm dependency, straight in the throwaway database: equal versions score 100 (as in the [69] tests). */
async function addCheckedDependency(appId: string) {
  const sql = postgres(process.env.DATABASE_URL!, {max: 1, onnotice: () => {}});
  try {
    const [{workspace_id: workspaceId}] = await sql`select workspace_id from apps where id = ${appId}`;
    await sql`insert into app_dependencies (id, workspace_id, app_id, name, current_version, latest_version, checked_at) values (gen_random_uuid(), ${workspaceId}, ${appId}, 'left-pad', '1.3.0', '1.3.0', now())`;
  } finally {
    await sql.end();
  }
}

/**
 * The mockup's list in a fresh workspace: a critical and a high entered notice (25 and 12 points), a cancellation
 * deadline in 6 days, a healthy app renewing in 60 days, one nothing checks, and one archived.
 */
async function mockupWorkspace(browser: Parameters<typeof signedInSession>[0]) {
  const {page, token} = await signedInSession(browser, await freshWorkspaceAdmin());
  const post = async (path: string, data: unknown) => {
    const response = await page.request.post(path, {headers: {authorization: `Bearer ${token}`, 'idempotency-key': randomUUID()}, data});
    expect(response.ok(), `${path} ${await response.text()}`).toBe(true);
    return response.json();
  };
  const owner = await post('/api/people', {name: 'Avery Owner', email: `avery.${randomUUID().slice(0, 8)}@example.test`});
  const addApp = async (name: string, extra: Record<string, unknown>) => (await post('/api/apps', {name, ownerId: owner.person.id, ...extra})).app as {id: string};
  const entered = (appId: string, severity: string, title: string) =>
    post('/api/notices', {category: 'pricing', severity, title, summary: 'The supplier wrote that a fee changes.', appIds: [appId]});

  const harbour = await addApp('Harbour Bookings', {kind: 'in_house', category: 'Bookings'});
  await addCheckedDependency(harbour.id);
  await entered(harbour.id, 'critical', 'Booking fee triples');
  const ledger = await addApp('Ledger Cloud', {kind: 'saas', category: 'Finance', vendor: 'Contoso'});
  await addCheckedDependency(ledger.id);
  await entered(ledger.id, 'high', 'Seat price rises');
  const payroll = await addApp('Payroll Cloud', {kind: 'saas', category: 'HR', vendor: 'Fabrikam', noticeDeadline: isoDay(6), renewalDate: isoDay(36)});
  await addCheckedDependency(payroll.id);
  const crm = await addApp('Fabrikam CRM', {kind: 'saas', category: 'Sales', vendor: 'Fabrikam', renewalDate: isoDay(60)});
  await addCheckedDependency(crm.id);
  await addApp('Contoso Wiki', {kind: 'citizen_built', category: 'Knowledge'});
  const old = await addApp('Old Intranet', {kind: 'in_house', category: 'Knowledge'});
  await post(`/api/apps/${old.id}/archive`, {});
  return page;
}

const table = (page: Page) => page.getByRole('table', {name: 'Applications'});
const row = (page: Page, name: string) => table(page).locator('tbody tr').filter({has: page.getByRole('link', {name, exact: true})});
const colour = (locator: Locator) => locator.evaluate((element) => getComputedStyle(element).color);
/** Each badge in a row as "text=variant". */
const badges = (locator: Locator) => locator.locator('[data-variant]').evaluateAll((nodes) => nodes.map((node) => `${node.textContent}=${node.getAttribute('data-variant')}`));
/** Visible, button-sized things filled with the accent, traced to their control (the [69] AC2 method). */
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

test('AC1 header: "5 active · 3 need attention · checked …" as one quiet line; then a quiet AI agent guide with its tooltip, Import CSV and the one primary, Add application', async ({browser}) => {
  const page = await mockupWorkspace(browser);
  await page.goto('/applications');
  await expect(page.getByRole('heading', {level: 1, name: 'Applications'})).toBeVisible();
  const meta = page.getByText(/^5 active · 3 need attention · (checked .+|not checked yet)$/);
  await expect(meta).toBeVisible();
  // [117] The Figma frame sets the whole line in one quiet colour: the list's Status column carries the state.
  expect(await colour(meta), 'the header line is quiet meta text').toBe(TEXT_SECONDARY);

  const guide = page.getByRole('button', {name: 'AI agent guide', exact: true});
  const importCsv = page.getByRole('button', {name: 'Import CSV'});
  const add = page.getByRole('button', {name: 'Add application', exact: true});
  const [guideBox, importBox, addBox] = [await guide.boundingBox(), await importCsv.boundingBox(), await add.boundingBox()];
  expect(guideBox!.x, 'the AI agent guide comes first').toBeLessThan(importBox!.x);
  expect(importBox!.x, 'then Import CSV, then Add application').toBeLessThan(addBox!.x);
  expect(await colour(guide), 'the guide reads as a link (the accent\'s link text, no fill)').toBe(TEXT_ACCENT);
  expect(await primaries(page), 'one primary').toEqual(['Add application']);
  await expect(async () => {
    await page.mouse.move(0, 0);
    await guide.hover();
    await expect(page.getByRole('tooltip')).toContainText('Markdown (.md) file to give your AI agent', {timeout: 2000});
  }).toPass({timeout: 15_000});
  // The mockup leaves Export out; the feature stays, as a quiet link.
  await expect(page.getByRole('button', {name: 'Export CSV'})).toBeVisible();
  await page.context().close();
});

test('AC2 view switch: tabs with plain counts, All first, beside "Filter by name"; each view keeps its URL and opens from it', async ({browser}) => {
  const page = await mockupWorkspace(browser);
  await page.goto('/applications');
  const views = page.getByRole('tablist', {name: 'Applications view'});
  await expect(views.getByRole('tab', {name: 'All 5', selected: true})).toBeVisible();
  expect((await views.getByRole('tab').allInnerTexts()).map((text) => text.replace(/\s+/g, ' ').trim())).toEqual(['All 5', 'Needs attention 3', 'Not monitored 1', 'Archived 1']);
  const search = page.getByRole('textbox', {name: 'Filter applications by name'});
  await expect(search).toHaveAttribute('placeholder', 'Filter by name');
  const [viewsBox, searchBox] = [await views.boundingBox(), await search.boundingBox()];
  expect(Math.abs(viewsBox!.y + viewsBox!.height / 2 - (searchBox!.y + searchBox!.height / 2)), 'the search sits beside the switch').toBeLessThan(8);

  for (const [name, query] of [
    [/^Needs attention/, /[?&]attention=1/],
    [/^Not monitored/, /[?&]health=not_monitored/],
    [/^Archived/, /[?&]state=archived/],
  ] as const) {
    await views.getByRole('tab', {name}).click();
    await expect(page).toHaveURL(query);
    await page.reload();
    await expect(views.getByRole('tab', {name, selected: true}), `${query} opens its view`).toBeVisible();
  }
  await expect(page.getByRole('table', {name: 'Archived applications'})).toContainText('Old Intranet');
  await views.getByRole('tab', {name: /^All/}).click();
  await expect(page).toHaveURL(/\/applications$/);
  await page.context().close();
});

test('AC3 filter row of secondary controls on the page, above the list: Type: any, Owner: anyone, Criticality: any, Health: any, and Sort: highest priority first at the right; Notices from a link shows while set and clears', async ({browser}) => {
  const page = await mockupWorkspace(browser);
  await page.goto('/applications');
  const type = page.getByRole('combobox', {name: 'Type'});
  const owner = page.getByRole('button', {name: /^Owner/});
  const criticality = page.getByRole('combobox', {name: 'Criticality'});
  const sort = page.getByRole('combobox', {name: 'Sort'});
  await expect(type).toHaveText('Type: any');
  await expect(owner).toHaveText('Owner: anyone');
  await expect(criticality).toHaveText('Criticality: any');
  await expect(sort).toHaveText('Sort: highest priority first');
  // [117] The row sits on the page itself (no muted band, as the Figma frame shows): the same surface as the page's
  // title. Each control is a filled, secondary one, so it reads apart from the page around it.
  const pageColour = await page.getByRole('heading', {level: 1, name: 'Applications'}).evaluate((element) => {
    for (let node: Element | null = element; node; node = node.parentElement) {
      const background = getComputedStyle(node).backgroundColor;
      if (background !== 'rgba(0, 0, 0, 0)' && background !== 'transparent') return background;
    }
    return getComputedStyle(document.body).backgroundColor;
  });
  const bar = await type.evaluate((element, sortElement) => {
    let node = element.parentElement;
    while (node && !node.contains(sortElement)) node = node.parentElement;
    for (; node; node = node.parentElement) {
      const background = getComputedStyle(node).backgroundColor;
      if (background !== 'rgba(0, 0, 0, 0)' && background !== 'transparent') return background;
    }
    return getComputedStyle(document.body).backgroundColor;
  }, await sort.elementHandle());
  expect(bar, 'the filter row is on the page, not a muted band').toBe(pageColour);
  expect(bar).not.toBe(MUTED);
  for (const control of [type, owner, criticality, sort]) {
    const fill = await control.evaluate((element) => {
      for (let node: Element | null = element; node; node = node.parentElement) {
        const background = getComputedStyle(node).backgroundColor;
        if (background !== 'rgba(0, 0, 0, 0)' && background !== 'transparent') return background;
      }
      return null;
    });
    expect(fill, 'a filled secondary control').not.toBe(pageColour);
  }
  const listTop = (await table(page).boundingBox())!.y;
  expect((await sort.boundingBox())!.y + (await sort.boundingBox())!.height, 'the filter row sits above the list').toBeLessThanOrEqual(listTop);
  const list = page.getByRole('tabpanel', {name: 'Applications list'});
  expect(await list.evaluate((panel, sortElement) => panel.contains(sortElement as Node), await sort.elementHandle()), 'not inside the list').toBe(false);
  expect((await sort.boundingBox())!.x, 'Sort sits at the right').toBeGreaterThan((await criticality.boundingBox())!.x + 200);
  await expect(page.getByRole('combobox', {name: 'Health'}), '[117] Health shows in the row, as the Figma frame has it').toHaveText('Health: any');
  await expect(page.getByRole('combobox', {name: 'Notices'})).toHaveCount(0);

  await type.click();
  await page.getByRole('option', {name: 'SaaS (bought)'}).click();
  await expect(page).toHaveURL(/kind=saas/);
  await expect(type).toHaveText('Type: SaaS (bought)');

  // Governance links in with a health filter; a shared link can carry open notices.
  await page.goto('/applications?health=healthy&open_notices=1');
  const health = page.getByRole('combobox', {name: 'Health'});
  await expect(health).toHaveText('Health: Healthy');
  await expect(page.getByRole('combobox', {name: 'Notices'})).toHaveText('Notices: Open notices');
  await health.click();
  await page.getByRole('option', {name: 'All health'}).click();
  await expect(page).not.toHaveURL(/health=/);
  await expect(health).toHaveText('Health: any');
  await page.getByRole('combobox', {name: 'Notices'}).click();
  await page.getByRole('option', {name: 'Any notices'}).click();
  await expect(page).toHaveURL(/\/applications$/);
  await expect(row(page, 'Fabrikam CRM')).toHaveCount(1);

  // [117] "Not monitored" in Health opens that tab, which has no Health control: keyboard focus moves to the tab.
  await health.click();
  await page.getByRole('option', {name: 'Not monitored', exact: true}).click();
  await expect(page.getByRole('tab', {name: /^Not monitored/, selected: true}), 'focus is on the tab the choice opened').toBeFocused();
  await expect(health).toHaveCount(0);
  await page.context().close();
});

test('AC4 the flat inventory row: the name over "type · category · vendor", the status (a notice\'s severity badge as on Notices, a deadline as "Due in 6 days", or the health as a dot and word in its state\'s colour), the highest issue, the score in its state\'s colour with its verdict and coverage, the owner, the next date over its kind, and a chevron to the application', async ({browser}) => {
  const page = await mockupWorkspace(browser);
  await page.goto('/applications');
  await expect(row(page, 'Harbour Bookings')).toBeVisible();
  const headers = (await table(page).getByRole('columnheader').allInnerTexts()).map((text) => text.trim()).filter(Boolean);
  expect(headers).toEqual(['Application', 'Status', 'Highest issue', 'Health', 'Owner', 'Next date']);
  /** The Status cell's word, read from the row's second cell. */
  const status = (locator: Locator) => locator.locator('td').nth(1).getByText(/\S/).first();
  /** The Status cell's badges, as "text=variant" (a status dot counts too). */
  const statusBadges = (locator: Locator) => badges(locator.locator('td').nth(1));

  const harbour = row(page, 'Harbour Bookings');
  await expect(harbour).toContainText('In-house · Bookings');
  await expect(status(harbour)).toHaveText('Critical');
  expect(await statusBadges(harbour), 'a critical notice is the solid red badge, as on Notices (brand.md urgency ramp)').toEqual(['Critical=error']);
  expect(await colour(harbour.getByText(/^\d+$/)), 'a critical score is red').toBe(TEXT_ERROR);
  expect(await colour(harbour.locator('td').nth(3).getByText('Critical', {exact: true})), 'its verdict beside it is red').toBe(TEXT_ERROR);
  await expect(harbour.getByRole('link', {name: 'Booking fee triples'})).toBeVisible();
  await expect(harbour.locator('td').nth(3), 'the coverage under the score').toContainText(/\d+ of \d+ checked/);
  // The chevron is a pointer target for the same page as the name, out of the tab order and hidden from screen readers,
  // so the name stays the row's one link for them.
  const chevron = harbour.locator('a[aria-hidden="true"]');
  await expect(chevron).toHaveCount(1);
  await expect(chevron, 'the chevron opens the application').toHaveAttribute('href', (await harbour.getByRole('link', {name: 'Harbour Bookings', exact: true}).getAttribute('href'))!);
  await expect(chevron).toHaveAttribute('tabindex', '-1');

  const ledger = row(page, 'Ledger Cloud');
  await expect(ledger).toContainText('SaaS (bought) · Finance · Contoso');
  await expect(status(ledger)).toHaveText('High');
  expect(await statusBadges(ledger), 'a high notice is red on its muted background, quieter than Critical').toEqual(['High=red']);
  expect(await colour(ledger.getByText(/^\d+$/)), 'a score that needs attention is amber').toBe(TEXT_WARNING);
  expect(await colour(ledger.getByText('Needs attention', {exact: true})), 'its verdict says so in amber').toBe(TEXT_WARNING);

  const payroll = row(page, 'Payroll Cloud');
  await expect(status(payroll), 'a deadline shows when it is due, not a severity').toHaveText('Due in 6 days');
  expect(await statusBadges(payroll), 'in amber, as on Overview').toEqual(['Due in 6 days=warning']);
  const deadline = payroll.getByText(/^\d{1,2} \w{3} \d{4}$/);
  expect(Number(await deadline.evaluate((element) => getComputedStyle(element).fontWeight)), 'the date stands out (medium)').toBeGreaterThanOrEqual(500);
  expect(await colour(payroll.getByText('notice deadline', {exact: true})), 'its kind is quiet below it').toBe(TEXT_SECONDARY);

  const crm = row(page, 'Fabrikam CRM');
  expect(await colour(crm.getByText(/^\d+$/)), 'a healthy score is plain').toBe(TEXT_PRIMARY);
  expect(await badges(crm)).toContain('Healthy=green');
  await expect(status(crm)).toHaveText('No active issues');
  expect(await colour(status(crm)), 'calm, in the success colour').toBe(TEXT_SUCCESS);
  expect(await statusBadges(crm), 'with its green dot').toEqual(['=success']);
  await expect(crm).toContainText('renewal');
  await expect(crm).toContainText('Avery Owner');
  await expect(crm, 'an owner still here is not flagged').not.toContainText('Left organisation');

  const wiki = row(page, 'Contoso Wiki');
  await expect(wiki).toContainText('Citizen-built · Knowledge');
  await expect(status(wiki), 'nothing checked says so in words, in grey').toHaveText('Not monitored');
  expect(await colour(status(wiki))).toBe(TEXT_SECONDARY);
  expect(await statusBadges(wiki), 'with its grey dot').toEqual(['=neutral']);
  await expect(wiki.locator('td').nth(3), 'the Health cell says so in words, and that nothing can be checked').toHaveText(/^—\s*Not monitored\s*No checks$/);
  await expect(wiki.getByRole('link', {name: 'Set up monitoring to start checks'})).toBeVisible();
  await expect(wiki).toContainText('None ahead');
  await page.context().close();
});

test('AC5 group headers: a dot and "Need attention · 3", "Not monitored · 1", "Looking good · 1" in that order, each in its state\'s colour on the list\'s surface; the foot says "Showing 5 of 5 applications" and the order', async ({browser}) => {
  const page = await mockupWorkspace(browser);
  await page.goto('/applications');
  const headers = [page.getByText('Need attention · 3', {exact: true}), page.getByText('Not monitored · 1', {exact: true}), page.getByText('Looking good · 1', {exact: true})];
  const tops: number[] = [];
  for (const header of headers) {
    await expect(header).toBeVisible();
    tops.push((await header.boundingBox())!.y);
    // The dot beside each heading; the word carries the meaning, so the dot is hidden from screen readers.
    await expect(header.locator('xpath=..').locator('[role="img"][aria-hidden="true"]')).toHaveCount(1);
  }
  // Decided in [69] and kept: an unchecked app never ranks below a healthy one ([23]).
  expect(tops).toEqual([...tops].sort((a, b) => a - b));
  expect(await colour(headers[0])).toBe(TEXT_WARNING);
  expect(await colour(headers[2])).toBe(TEXT_SUCCESS);
  const surface = await headers[0].evaluate((element) => {
    for (let node: Element | null = element; node; node = node.parentElement) {
      const background = getComputedStyle(node).backgroundColor;
      if (background !== 'rgba(0, 0, 0, 0)' && background !== 'transparent') return background;
    }
    return null;
  });
  expect(surface, 'on the list\'s own surface, not the page colour').toBe(THEME.backgroundSurface);
  // [117] The count and the order share one live region, so a new sort is announced too.
  const foot = page.getByRole('status').filter({hasText: 'Showing 5 of 5 applications'});
  await expect(foot).toBeVisible();
  await expect(foot.getByText('Sorted by highest priority first', {exact: true})).toBeVisible();
  await page.goto('/applications?sort=name');
  await expect(foot).toBeVisible();
  await expect(foot.getByText('Sorted by name (A–Z)', {exact: true})).toBeVisible();
  await page.context().close();
});

test('AC6 every view at 360, 768 and 1280 px: no sideways scroll, axe clean and exactly one primary, Add application', async ({browser}) => {
  test.setTimeout(180_000);
  const page = await mockupWorkspace(browser);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize({width: viewport.width, height: viewport.height});
    for (const url of ['/applications', '/applications?attention=1', '/applications?health=not_monitored', '/applications?state=archived', '/applications?q=zzz-none']) {
      await page.goto(url);
      await expect(page.getByRole('tablist', {name: 'Applications view'})).toBeVisible();
      await expectNoHorizontalScroll(page);
      expect(await primaries(page), `${viewport.width} px ${url}`).toEqual(['Add application']);
      await expectNoAxeViolations(page);
    }
  }
  await page.goto('/applications');
  await captureAtAllWidths(page, 'applications-mockup');
  await page.goto('/applications?state=archived');
  await captureAtAllWidths(page, 'applications-mockup-archived');
  await page.context().close();
});
