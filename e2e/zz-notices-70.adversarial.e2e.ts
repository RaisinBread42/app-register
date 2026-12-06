/**
 * Adversarial e2e for [70] Notices redesign (urgency groups, view switch, one primary in the drawer). Tests that change
 * data make their own workspace (e2e/fresh-workspace.ts), so the run's seeded workspace is untouched; the read-only ones
 * use it. Fictional data only. Left uncommitted on purpose: a failure is a finding.
 */
import {randomUUID} from 'node:crypto';
import {expect, test, type Browser, type Page} from '@playwright/test';
import postgres from 'postgres';
import {freshWorkspaceAdmin, signedInSession} from './fresh-workspace';
import {expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';
import {THEME} from './theme-colours';

/** The theme's colours as the browser reports them, read from the built theme (theme-colours.ts). */
const ACCENT = THEME.accent;
const STATE_TEXT = [THEME.textError, THEME.textWarning, THEME.textInfo, THEME.textSuccess];

type EnteredNotice = {id: string; matches: {id: string}[]};

async function workspace(browser: Browser) {
  const {page, token} = await signedInSession(browser, await freshWorkspaceAdmin());
  const post = async (path: string, data: unknown) => {
    const response = await page.request.post(path, {headers: {authorization: `Bearer ${token}`, 'idempotency-key': randomUUID()}, data});
    expect(response.ok(), `${path} ${await response.text()}`).toBe(true);
    return response.json();
  };
  const owner = await post('/api/people', {name: 'Robin Calm', email: `robin.${randomUUID().slice(0, 8)}@example.test`});
  const addApp = async (name: string) => (await post('/api/apps', {name, kind: 'in_house', ownerId: owner.person.id})).app as {id: string};
  const addNotice = async (appId: string, severity: string, title: string) =>
    (await post('/api/notices', {category: 'pricing', severity, title, summary: 'The supplier wrote that a fee changes.', appIds: [appId]})).notice as EnteredNotice;
  const setStatus = (matchId: string, data: Record<string, string>) => post(`/api/notice-matches/${matchId}/status`, data);
  return {page, addApp, addNotice, setStatus};
}

async function withDb<T>(run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = postgres(process.env.DATABASE_URL!, {max: 1, onnotice: () => {}});
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}

const rows = (page: Page) => page.locator('a[data-inbox-row]');
/** [118] Headings read "High priority · 2"; the view switch is a segmented control (radios); wide screens show the notice in a panel. */
const urgencyHeading = (page: Page, name: string) => page.getByRole('heading', {level: 2, name: new RegExp(`^${name} · \\d+$`)});
const panel = (page: Page) => page.getByRole('region', {name: 'Selected notice'});
const settled = (page: Page) =>
  page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== 'running' || animation.effect?.getTiming().iterations === Infinity));

/** Visible, button-sized things in the open notice filled with the accent, traced to their control (the AC2 test's method). */
async function drawerPrimaries(page: Page): Promise<string[]> {
  await settled(page);
  return panel(page).evaluate((root, accent) => {
    const filled = [...root.querySelectorAll('*')].filter((element) => element.getBoundingClientRect().height >= 20 && element.checkVisibility() && getComputedStyle(element).backgroundColor === accent);
    return [...new Set(filled.map((element) => element.closest('button, a')?.textContent?.trim() ?? element.tagName))];
  }, ACCENT);
}

test('ADV70-E1 on the Handled tab a handled critical notice is not headed "High priority" in red while the header says "0 high-priority notices"', async ({browser}) => {
  const {page, addApp, addNotice, setStatus} = await workspace(browser);
  const app = await addApp('Ledger Lite');
  const critical = await addNotice(app.id, 'critical', 'Licence fee doubles from January');
  await addNotice(app.id, 'low', 'Invoice address changes');
  await setStatus(critical.matches[0].id, {status: 'handled', note: 'Budget approved in change 12'});

  await page.goto('/notices');
  await expect(page.getByText(/^1 open · 0 high-priority notices · /), 'precondition: the header').toBeVisible();
  await page.getByRole('radio', {name: /^Handled/}).click();
  await expect(page).toHaveURL(/status=handled/);
  await expect(rows(page).filter({hasText: 'Licence fee doubles'}), 'precondition: the handled notice is listed').toHaveCount(1);
  const actNow = page.getByRole('heading', {level: 2, name: /^High priority/});
  const heading = (await actNow.count()) ? {text: await actNow.first().textContent(), color: await actNow.first().evaluate((element) => getComputedStyle(element).color)} : null;
  expect(heading, 'a handled notice headed as one to act on now (brand.md: handled notices stay quiet; colour means state)').toBeNull();
  await page.context().close();
});

test('ADV70-E2 an empty Snoozed or Handled tab, with no filter set, does not tell the user to clear filters', async ({browser}) => {
  const {page, addApp, addNotice} = await workspace(browser);
  const app = await addApp('Ledger Lite');
  await addNotice(app.id, 'low', 'Invoice address changes');

  await page.goto('/notices');
  await expect(rows(page)).toHaveCount(1);
  for (const tab of ['Snoozed', 'Handled']) {
    await page.getByRole('radio', {name: new RegExp(`^${tab}`)}).click();
    await expect(page.getByRole('radio', {name: new RegExp(`^${tab}`), checked: true})).toBeVisible();
    await expect(rows(page)).toHaveCount(0);
    for (const combobox of ['Severity', 'Kind', 'Application']) {
      await expect(page.getByRole('combobox', {name: combobox}), `precondition: ${combobox} is not set`).toContainText(/^(All|Any) /);
    }
    const said = await page.getByText(/No notices match your filters|Change or clear the filters/).allTextContents();
    expect(said, `the empty ${tab} tab names filters that are not set (hasNarrowingFilters: status is not a filter)`).toEqual([]);
  }
  await page.context().close();
});

test('ADV70-E3 the Governance Board\'s "handled in the last 30 days" link lands on a tab that says "Handled" yet hides older handled notices without a word', async ({browser}) => {
  const {page, addApp, addNotice, setStatus} = await workspace(browser);
  const app = await addApp('Ledger Lite');
  const old = await addNotice(app.id, 'medium', 'Support fee rose last summer');
  await setStatus(old.matches[0].id, {status: 'handled', note: 'Budgeted in change 7'});
  await withDb((sql) => sql`update app_notice_matches set status_changed_at = now() - interval '45 days' where id = ${old.matches[0].id}`);

  await page.goto('/notices?status=handled');
  await expect(rows(page).filter({hasText: 'Support fee rose'}), 'precondition: it is handled').toHaveCount(1);
  await page.goto('/notices?status=handled_recently');
  await expect(page.getByRole('radio', {name: /^Handled/, checked: true}), 'the deliberate choice: Handled is selected').toBeVisible();
  const shown = await rows(page).filter({hasText: 'Support fee rose'}).count();
  const saysWindow = await page.getByText(/30 days/).count();
  expect({shown, saysWindow}, 'under a tab named "Handled", a handled notice is missing and nothing says the list is the last 30 days').not.toEqual({shown: 0, saysWindow: 0});
  await page.context().close();
});

test('ADV70-E4 j and k walk across the group tables in order, and r marks a row in a later group and keeps focus on it', async ({browser}) => {
  const {page, addApp, addNotice} = await workspace(browser);
  const app = await addApp('Ledger Lite');
  await addNotice(app.id, 'critical', 'Licence fee doubles from January');
  await addNotice(app.id, 'low', 'Invoice address changes');

  await page.goto('/notices');
  await expect(urgencyHeading(page, 'High priority')).toBeVisible();
  await expect(urgencyHeading(page, 'To look at')).toBeVisible();
  // The rows are drawn before the page is interactive; a key pressed before that does nothing. Each try starts again.
  await expect(async () => {
    await page.getByRole('heading', {level: 1, name: 'Notices'}).click();
    await page.keyboard.press('j');
    await expect(rows(page).nth(0)).toBeFocused({timeout: 1000});
  }).toPass({timeout: 15_000});
  await expect(rows(page).nth(0)).toHaveText('Licence fee doubles from January');
  await page.keyboard.press('j');
  await expect(rows(page).nth(1)).toBeFocused();
  await expect(rows(page).nth(1)).toHaveText('Invoice address changes');
  await page.keyboard.press('r');
  await expect(page.getByRole('region', {name: 'Notifications'}).getByText('Marked as reviewing: Invoice address changes')).toBeVisible();
  await expect(rows(page).nth(1), 'focus stays on the row after r').toBeFocused();
  await page.keyboard.press('k');
  await expect(rows(page).nth(0)).toBeFocused();
  await page.context().close();
});

test('ADV70-E5 the open notice has exactly one primary in every status (new, reviewing, snoozed, handled) and in every form', async ({browser}) => {
  const {page, addApp, addNotice, setStatus} = await workspace(browser);
  const app = await addApp('Ledger Lite');
  await addApp('Portal Zeta');
  const entered = await addNotice(app.id, 'high', 'Licence fee doubles from January');
  const matchId = entered.matches[0].id;
  const drawer = panel(page);
  const seen: Record<string, string[]> = {};

  const visit = async (status: string) => {
    await page.goto(`/notices?notice=${matchId}`);
    await expect(drawer).toBeVisible();
    seen[status] = await drawerPrimaries(page);
    const forms = status === 'new' || status === 'reviewing' ? ['Mark handled', 'Snooze', 'Assign owner', 'Link to more applications'] : ['Assign owner', 'Link to more applications'];
    for (const opener of forms) {
      await drawer.getByRole('button', {name: opener, exact: true}).click();
      await expect(drawer.getByRole('button', {name: 'Cancel'})).toBeVisible();
      seen[`${status} › ${opener}`] = await drawerPrimaries(page);
      await drawer.getByRole('button', {name: 'Cancel'}).click();
    }
  };
  await visit('new');
  await setStatus(matchId, {status: 'reviewing'});
  await visit('reviewing');
  await setStatus(matchId, {status: 'snoozed', note: 'Vendor reply due', snoozedUntil: '2099-01-01'});
  await visit('snoozed');
  await setStatus(matchId, {status: 'handled', note: 'Budget approved in change 12'});
  await visit('handled');

  const counts = Object.fromEntries(Object.entries(seen).map(([key, primaries]) => [key, primaries.length]));
  expect(counts, JSON.stringify(seen)).toEqual(Object.fromEntries(Object.keys(seen).map((key) => [key, 1])));
  await page.context().close();
});

test('ADV70-E6 every urgency heading is in a state colour, on the list surface, never on the page background or the muted fill', async ({page}) => {
  await page.goto('/notices');
  const names = ['High priority', 'Due soon', 'To look at'];
  for (const name of names) {
    await expect(urgencyHeading(page, name), `seeded data shows ${name}`).toBeVisible();
  }
  const found = await page.evaluate((labels) => {
    const resolve = (value: string) => {
      const probe = document.createElement('i');
      probe.style.backgroundColor = value;
      document.body.append(probe);
      const color = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return color;
    };
    // A see-through background, as this browser reports it, so the walk skips it without a colour written here.
    const clear = resolve('transparent');
    const behind = (element: Element | null): string => {
      for (let at = element; at; at = at.parentElement) {
        const color = getComputedStyle(at).backgroundColor;
        if (color !== clear) return color;
      }
      return 'none';
    };
    const pageBackground = resolve('var(--color-background-body)');
    const mutedFill = resolve('var(--color-background-muted)');
    const headings = [...document.querySelectorAll('h2')].filter((heading) => labels.some((label) => heading.textContent?.startsWith(label)));
    return {pageBackground, mutedFill, headings: headings.map((heading) => ({text: heading.textContent, color: getComputedStyle(heading).color, behind: behind(heading)}))};
  }, names);
  expect(found.headings).toHaveLength(3);
  for (const heading of found.headings) {
    expect(STATE_TEXT, `${heading.text}: a state colour`).toContain(heading.color);
    expect(heading.behind, `${heading.text}: not the page background`).not.toBe(found.pageBackground);
    expect(heading.behind, `${heading.text}: not the muted fill (brand.md: on the list's own surface)`).not.toBe(found.mutedFill);
  }
});

test('ADV70-E7 at 360 px the drawer reads severity, title, application, What to do, its actions, then the evidence; no sideways scroll; axe passes', async ({browser}) => {
  const {page, addApp, addNotice} = await workspace(browser);
  const app = await addApp('Ledger Lite');
  await addNotice(app.id, 'critical', 'Licence fee doubles from January');
  await addNotice(app.id, 'low', 'Invoice address changes');
  await page.setViewportSize({width: 360, height: 780});
  await page.goto('/notices');
  await expect(rows(page)).toHaveCount(2);
  await expectNoHorizontalScroll(page);
  await expectNoAxeViolations(page);
  await rows(page).filter({hasText: 'Licence fee doubles'}).click();
  const drawer = page.getByRole('dialog');
  await expect(drawer).toBeVisible();
  await settled(page);
  const top = async (locator: ReturnType<Page['locator']>) => (await locator.boundingBox())!.y;
  // [77] The application is the "Affects" line, and the evidence is label and value pairs, not headings.
  const order = [
    await top(drawer.getByText(/^(Critical|High|Medium|Low|Unknown)$/).first()),
    await top(drawer.getByRole('heading', {level: 2})),
    await top(drawer.getByText(/^Affects Ledger Lite/)),
    await top(drawer.getByRole('heading', {name: 'What to do'})),
    await top(drawer.getByRole('button', {name: 'Mark reviewing'})),
    await top(drawer.getByText('What happened', {exact: true})),
    await top(drawer.getByText('Why we think so', {exact: true})),
    await top(drawer.getByText('Source', {exact: true})),
  ];
  expect(order, 'top to bottom').toEqual([...order].sort((a, b) => a - b));
  const primaries = await drawer.evaluate((root, accent) => {
    const filled = [...root.querySelectorAll('*')].filter((element) => element.getBoundingClientRect().height >= 20 && element.checkVisibility() && getComputedStyle(element).backgroundColor === accent);
    return [...new Set(filled.map((element) => element.closest('button, a')?.textContent?.trim() ?? element.tagName))];
  }, ACCENT);
  expect(primaries).toEqual(['Mark reviewing']);
  await expectNoHorizontalScroll(page);
  await expectNoAxeViolations(page);
  await page.context().close();
});

test('ADV70-E8 Back from a notice opened on the Snoozed tab returns to the Snoozed tab; Forward reopens the notice', async ({browser}) => {
  const {page, addApp, addNotice, setStatus} = await workspace(browser);
  const app = await addApp('Ledger Lite');
  const snoozed = await addNotice(app.id, 'high', 'Licence fee doubles from January');
  await addNotice(app.id, 'low', 'Invoice address changes');
  await setStatus(snoozed.matches[0].id, {status: 'snoozed', note: 'Vendor reply due', snoozedUntil: '2099-01-01'});

  await page.goto('/notices');
  await page.getByRole('radio', {name: /^Snoozed/}).click();
  await expect(page).toHaveURL(/status=snoozed$/);
  await rows(page).filter({hasText: 'Licence fee doubles'}).click();
  await expect(panel(page).getByRole('heading', {level: 2, name: 'Licence fee doubles from January'})).toBeVisible();
  await expect(page).toHaveURL(/status=snoozed&notice=/);
  await page.goBack();
  await expect(page).toHaveURL(/status=snoozed$/);
  await expect(page.getByRole('radio', {name: /^Snoozed/, checked: true})).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(/status=snoozed&notice=/);
  await expect(panel(page).getByRole('heading', {level: 2, name: 'Licence fee doubles from January'})).toBeVisible();
  await page.context().close();
});

test('ADV70-E9 the tab counts, the header and the nav agree with the rows each view shows, and the Overview\'s snoozed link opens the Snoozed tab', async ({browser}) => {
  const {page, addApp, addNotice, setStatus} = await workspace(browser);
  const app = await addApp('Ledger Lite');
  await addNotice(app.id, 'critical', 'Licence fee doubles from January');
  await addNotice(app.id, 'low', 'Invoice address changes');
  const snoozed = await addNotice(app.id, 'medium', 'Support fee rises');
  const handled = await addNotice(app.id, 'high', 'Seat price changes');
  await setStatus(snoozed.matches[0].id, {status: 'snoozed', note: 'Vendor reply due', snoozedUntil: '2099-01-01'});
  await setStatus(handled.matches[0].id, {status: 'handled', note: 'Budget approved in change 12'});

  await page.goto('/');
  await page.getByRole('link', {name: '1 snoozed'}).first().click();
  await expect(page).toHaveURL(/\/notices\?status=snoozed$/);
  await expect(page.getByRole('radio', {name: /^Snoozed 1$/, checked: true})).toBeVisible();
  await expect(rows(page)).toHaveCount(1);
  await page.getByRole('radio', {name: /^Open/}).click();
  await expect(page.getByRole('radio', {name: /^Open 2$/, checked: true})).toBeVisible();
  await expect(rows(page)).toHaveCount(2);
  await expect(page.getByText(/^2 open · 1 high-priority notice · /)).toBeVisible();
  await expect(page.getByRole('navigation').first().getByRole('link', {name: /^Notices 2$/})).toBeVisible();
  await page.context().close();
});
