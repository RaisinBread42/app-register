import {randomUUID} from 'node:crypto';
import {expect, test, type Browser, type Locator, type Page} from '@playwright/test';
import postgres from 'postgres';
import {freshWorkspaceAdmin, signedInSession} from './fresh-workspace';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/**
 * [80] Application icons from the app's website. The e2e server has no outside network (e2e/block-network.cjs), so a
 * real fetch always fails: the icon a test needs is written straight into app_icons, as a fetch would store it, and the
 * failure words are what a site that cannot be reached gives. Each test has a workspace of its own. Fictional data only.
 */

/** A small purple tile, as an SVG icon (served with its CSP; shown only through <img>). */
const SVG_ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="3" fill="#612ccc"/><circle cx="8" cy="8" r="4" fill="#fff"/></svg>';
const UNREACHABLE = 'Could not get an icon from this site';

async function workspace(browser: Browser) {
  const {page, token} = await signedInSession(browser, await freshWorkspaceAdmin());
  const post = async (path: string, data?: unknown) => {
    const response = await page.request.post(path, {headers: {authorization: `Bearer ${token}`, 'idempotency-key': randomUUID()}, data});
    expect(response.ok(), `${path} ${await response.text()}`).toBe(true);
    return response.json();
  };
  const owner = await post('/api/people', {name: 'Robin Icon', email: `robin.${randomUUID().slice(0, 8)}@example.test`});
  const addApp = async (name: string, extra: Record<string, unknown> = {}) => (await post('/api/apps', {name, kind: 'saas', ownerId: owner.person.id, ...extra})).app as {id: string};
  return {page, token, post, addApp};
}

/** Stores an icon for the app as a successful fetch would. */
async function seedIcon(appId: string) {
  const sql = postgres(process.env.DATABASE_URL!, {max: 1, onnotice: () => {}});
  try {
    await sql`insert into app_icons (app_id, workspace_id, website_url, content_type, bytes, source_url, fetched_at, failure)
      select id, workspace_id, website_url, 'image/svg+xml', ${Buffer.from(SVG_ICON)}, website_url || '/icon.svg', now(), null from apps where id = ${appId}
      on conflict (app_id) do update set content_type = excluded.content_type, bytes = excluded.bytes, source_url = excluded.source_url, fetched_at = now(), failure = null`;
  } finally {
    await sql.end();
  }
}

/** The app's icon images inside `scope`: decorative (alt=""), and loaded. */
async function expectIconIn(scope: Locator, appId: string, where: string) {
  const image = scope.locator(`img[src*="/applications/${appId}/icon?v="]`).first();
  await expect(image, `${where}: the icon shows`).toBeVisible();
  await expect(image, `${where}: the name sits beside it, so the image is decorative`).toHaveAttribute('alt', '');
  await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth), {message: `${where}: the image loaded`}).toBeGreaterThan(0);
}

/** An Atlas with a stored icon and an open critical notice, and a Down Desk whose site cannot be reached. */
async function iconWorkspace(browser: Browser) {
  const ws = await workspace(browser);
  const atlas = await ws.addApp('Atlas Bookings', {websiteUrl: 'https://atlas.invalid'});
  await seedIcon(atlas.id);
  const notice = (await ws.post('/api/notices', {category: 'licensing', severity: 'critical', title: 'Licence ends with no renewal offer', summary: 'The supplier wrote that the licence ends.', appIds: [atlas.id]})).notice as {matches: {id: string}[]};
  const down = await ws.addApp('Down Desk', {websiteUrl: 'https://down.invalid'});
  return {...ws, atlas, down, matchId: notice.matches[0].id};
}

test('AC3 a stored icon replaces the initials wherever the name shows: Applications, its page, Overview, Notices, Governance and search', async ({browser}) => {
  const {page, atlas, matchId} = await iconWorkspace(browser);

  await page.goto('/applications');
  await expectIconIn(page.getByRole('row').filter({hasText: 'Atlas Bookings'}), atlas.id, 'Applications list');
  await captureAtAllWidths(page, 'app-icons-applications');

  await page.goto(`/applications?q=${encodeURIComponent('Atlas')}`);
  await expectIconIn(page.getByRole('row').filter({hasText: 'Atlas Bookings'}), atlas.id, 'search results');

  await page.goto(`/applications/${atlas.id}`);
  await expectIconIn(page.getByRole('main'), atlas.id, 'application page header');
  await expect(page.getByText('AB', {exact: true}), 'no initials beside the icon').toHaveCount(0);
  await captureAtAllWidths(page, 'app-icons-detail');

  await page.goto('/');
  await expectIconIn(page.getByRole('list', {name: 'Needs you today'}), atlas.id, 'Overview queue');
  await expectIconIn(page.getByRole('heading', {name: 'Recently'}).locator('xpath=..'), atlas.id, 'Overview Recently');
  await captureAtAllWidths(page, 'app-icons-overview');

  await page.goto(`/notices?notice=${matchId}`);
  await expectIconIn(page.getByRole('region', {name: 'Notices list'}), atlas.id, 'Notices rows');
  await expectIconIn(page.getByRole('region', {name: 'Selected notice'}), atlas.id, 'Notices panel');

  await page.goto('/governance');
  await expectIconIn(page.getByRole('listitem').filter({hasText: 'Atlas Bookings'}), atlas.id, 'Governance rows');
});

test('AC3 an application with no icon keeps its initials; the icon itself is served so nothing in it can run', async ({browser}) => {
  const {page, atlas, down} = await iconWorkspace(browser);
  await page.goto(`/applications/${down.id}`);
  await expect(page.getByRole('heading', {level: 1, name: 'Down Desk'})).toBeVisible();
  await expect(page.locator(`img[src*="/applications/${down.id}/icon"]`)).toHaveCount(0);
  await expect(page.getByRole('main').getByText('DD', {exact: true}).first()).toBeVisible();

  const icon = await page.request.get(`/applications/${atlas.id}/icon?v=1`);
  expect(icon.status()).toBe(200);
  expect(icon.headers()).toMatchObject({'content-type': 'image/svg+xml', 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=86400'});
  expect(icon.headers()['content-security-policy']).toContain("default-src 'none'");
  expect((await page.request.get(`/applications/${down.id}/icon?v=1`)).status()).toBe(404);
});

test('AC1 AC6 the website is on the form and the page as a safe link; a site that cannot be reached is said in words and the save still stands', async ({browser}) => {
  const {page, down} = await iconWorkspace(browser);
  await page.goto(`/applications/${down.id}`);
  await expect(page.getByText(UNREACHABLE), 'added with a site that cannot be reached: saved, and said').toBeVisible();
  await page.goto(`/applications/${down.id}/edit`);
  const website = page.getByLabel('Website');
  await expect(website).toHaveValue('https://down.invalid');
  await website.fill('http://down-desk.invalid');
  await page.getByRole('button', {name: 'Save changes'}).click();
  await page.waitForURL(`**/applications/${down.id}`);

  const link = page.getByRole('link', {name: 'http://down-desk.invalid'});
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(page.getByText(UNREACHABLE)).toBeVisible();
  await expectNoAxeViolations(page);
  await expectNoHorizontalScroll(page);
});

test('AC4 "Use initials instead" and "Fetch again" are on the application page', async ({browser}) => {
  const {page, atlas} = await iconWorkspace(browser);
  await page.goto(`/applications/${atlas.id}`);
  await expectIconIn(page.getByRole('main'), atlas.id, 'before');
  await page.getByRole('button', {name: 'Use initials instead'}).click();
  await expect(page.locator(`img[src*="/applications/${atlas.id}/icon"]`)).toHaveCount(0);
  await expect(page.getByRole('main').getByText('AB', {exact: true}).first()).toBeVisible();
  await expect(page.getByRole('button', {name: 'Use initials instead'})).toHaveCount(0);

  // The e2e server cannot reach any site, so fetching again says why in words; the page stays usable.
  await page.getByRole('button', {name: 'Fetch again'}).click();
  await expect(page.getByText(UNREACHABLE)).toBeVisible();
  await expectViewportFits(page);
});

async function expectViewportFits(page: Page) {
  await page.setViewportSize({width: 360, height: 780});
  await expectNoHorizontalScroll(page);
}
