/**
 * Adversarial e2e for [68] Overview redesign. Each test makes its own workspace (e2e/fresh-workspace.ts), so the
 * run's seeded workspace is untouched. Fictional data only. [77] Rewritten to the mockup's layout, same intent.
 */
import {randomUUID} from 'node:crypto';
import {expect, test, type Page} from '@playwright/test';
import postgres from 'postgres';
import {freshWorkspaceAdmin, signedInSession} from './fresh-workspace';
import {expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/** The theme's error colours as the browser reports them (docs/design/tokens.md), as in overview-hero.e2e.ts. */
const ERROR_COLOURS = ['rgb(180, 42, 62)', 'rgb(196, 49, 74)', 'rgb(252, 232, 236)'];

const isoDay = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

async function workspace(browser: Parameters<typeof signedInSession>[0]) {
  const {page, token} = await signedInSession(browser, await freshWorkspaceAdmin());
  const post = async (path: string, data: unknown) => {
    const response = await page.request.post(path, {headers: {authorization: `Bearer ${token}`, 'idempotency-key': randomUUID()}, data});
    expect(response.ok(), `${path} ${await response.text()}`).toBe(true);
    return response.json();
  };
  const get = async (path: string) => (await page.request.get(path, {headers: {authorization: `Bearer ${token}`}})).json();
  const owner = await post('/api/people', {name: 'Robin Calm', email: `robin.${randomUUID().slice(0, 8)}@example.test`});
  return {page, post, get, ownerId: owner.person.id as string};
}

/** Texts of everything in main drawn in the theme's error colours. */
const redOn = (page: Page) =>
  page.evaluate((colours) => {
    const main = document.querySelector('main') ?? document.body;
    return [...main.querySelectorAll('*')]
      .filter((element) => {
        const style = getComputedStyle(element);
        return colours.includes(style.color) || colours.includes(style.backgroundColor);
      })
      .map((element) => element.textContent?.trim().slice(0, 40));
  }, ERROR_COLOURS);

test('ADV68-E1 AC2: a deadline passed with no decision (its notice snoozed for a week) is not the calm state: the hero names it', async ({browser}) => {
  const {page, post, get, ownerId} = await workspace(browser);
  // A notice deadline ten days ago, no decision recorded: the API's sync raises the [34] Deadline notice for it.
  const {app} = await post('/api/apps', {name: 'Ledger Lite', kind: 'saas', ownerId, noticeDeadline: isoDay(-10), renewalDate: isoDay(20)});
  const {notices} = await get(`/api/notices?appId=${app.id}`);
  const match = notices.flatMap((notice: {matches: {id: string; app: {id: string}}[]}) => notice.matches).find((row: {app: {id: string}}) => row.app.id === app.id);
  expect(match, 'precondition: the Deadline notice was raised').toBeDefined();
  // The Admin snoozes it until the budget meeting next week; the contract still has no decision.
  await post(`/api/notice-matches/${match.id}/status`, {status: 'snoozed', snoozedUntil: isoDay(7), note: 'Decide at the budget meeting'});

  // Decided in [68]: overdue is the loudest state (brand.md), so the page is not calm; its red badge in Coming up stays.
  await page.goto('/');
  await expect(page.getByRole('heading', {level: 2, name: '1 notice deadline passed with no decision'})).toBeVisible();
  await expect(page.getByText('Nothing needs you today')).toHaveCount(0);
  expect(await redOn(page)).toEqual(['Passed with no decision']);
  await page.context().close();
});

test('ADV68-E2 AC1: with open notices and sources out of date, the count and the queue are the first content of the page; 360px and axe hold', async ({browser}) => {
  const {page, post, ownerId} = await workspace(browser);
  const {app} = await post('/api/apps', {name: 'Portal Zeta', kind: 'saas', ownerId});
  await post('/api/notices', {category: 'licensing', severity: 'critical', title: 'Licence ends with no renewal offer', summary: 'The supplier wrote that the licence ends.', appIds: [app.id]});
  await post('/api/notices', {category: 'pricing', severity: 'high', title: 'Per-seat price rises 8%', summary: 'The supplier wrote that the price rises.', appIds: [app.id]});
  // One dependency whose last check answered three days ago: the npm and OSV sources are out of date (36-hour window).
  const sql = postgres(process.env.DATABASE_URL!, {max: 1, onnotice: () => {}});
  try {
    const [{workspace_id: workspaceId}] = await sql`select workspace_id from apps where id = ${app.id}`;
    await sql`insert into app_dependencies (id, workspace_id, app_id, name, current_version, latest_version, checked_at) values (gen_random_uuid(), ${workspaceId}, ${app.id}, 'left-pad', '1.3.0', '1.3.0', now() - interval '3 days')`;
  } finally {
    await sql.end();
  }

  await page.goto('/');
  const count = page.getByRole('heading', {level: 2, name: /^\d+ needs? you today$/});
  const banner = page.getByText(/^\d+ sources? (is|are) out of date$/);
  await expect(count, 'precondition: the count shows').toBeVisible();
  await expect(banner, 'precondition: the stale-source banner shows').toBeVisible();
  const [countBox, bannerBox] = [(await count.boundingBox())!, (await banner.boundingBox())!];
  expect(countBox.y, 'AC1: the count is the first content, above the stale-source banner').toBeLessThan(bannerBox.y);

  await expectNoAxeViolations(page);
  await page.setViewportSize({width: 360, height: 780});
  await page.waitForLoadState('networkidle');
  await expectNoHorizontalScroll(page);
  await expectNoAxeViolations(page);
  await page.context().close();
});
