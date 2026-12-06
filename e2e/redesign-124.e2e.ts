import {randomUUID} from 'node:crypto';
import {expect, test, type Page} from '@playwright/test';
import postgres from 'postgres';
import {VIEWPORTS} from './e2e-config';
import {freshWorkspaceAdmin, signedInSession} from './fresh-workspace';
import {expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/**
 * [124] The redesigned states no other e2e renders: the stack check before a check, the Connect code form with
 * "Before you connect", the Plans summary card on a free workspace, and a leaver who holds only access. Each fits and
 * passes axe at every width in light and dark. Ported from the [124] adversarial review. Fictional data only.
 */

/** As AGENT_SESSION_MINUTES, FREE_PLAN_LIMIT.apps and STACK_CHECK_RESULT_DAYS in src/lib/constants.ts (e2e files do not import app code). */
const AGENT_SESSION_MINUTES = 60;
const FREE_APPS = 10;
const STACK_CHECK_RESULT_DAYS = 30;

async function fitsAndPassesAxeInBothThemes(page: Page): Promise<void> {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({colorScheme: scheme});
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize({width: viewport.width, height: viewport.height});
      await expectNoHorizontalScroll(page);
      await expectNoAxeViolations(page);
    }
  }
  await page.emulateMedia({colorScheme: 'light'});
}

test.describe('stack check before a check, signed out', () => {
  test.use({storageState: {cookies: [], origins: []}});

  test('the text area keeps its accessible name, each kind of finding has its word, and the retention note says what is kept', async ({page}) => {
    await page.goto('/check');
    await expect(page.getByRole('textbox', {name: 'Paste a package.json or a public GitHub repository URL', exact: true})).toBeVisible();
    const kinds = page.getByRole('list', {name: 'What the result holds'}).getByRole('listitem');
    await expect(kinds).toHaveCount(3);
    for (const word of ['Security advisories', 'End of support', 'Available updates']) {
      await expect(kinds.filter({hasText: word})).toHaveCount(1);
    }
    await expect(page.getByText(`only the package names, versions and their result, for ${STACK_CHECK_RESULT_DAYS} days`)).toBeVisible();
    await expect(page.getByRole('link', {name: 'Track your apps free'})).toBeVisible();
    await fitsAndPassesAxeInBothThemes(page);
  });
});

test('Connect code form: "Before you connect" names the session length and links to Settings › AI agents', async ({page}) => {
  await page.goto('/connect');
  await expect(page.getByRole('heading', {name: 'Before you connect'})).toBeVisible();
  await expect(page.getByText(`It stays connected for ${AGENT_SESSION_MINUTES} minutes.`, {exact: false})).toBeVisible();
  await expect(page.getByRole('link', {name: 'Settings › AI agents'})).toBeVisible();
  await fitsAndPassesAxeInBothThemes(page);
});

test('Plans on a free workspace with 2 active applications and 1 archived: the summary figure counts only the active ones', async ({browser}) => {
  const email = await freshWorkspaceAdmin();
  const sql = postgres(process.env.DATABASE_URL!, {max: 1, onnotice: () => {}});
  try {
    await sql`update workspaces set plan = 'free' where id = (select m.workspace_id from memberships m join users u on u.id = m.user_id where u.email = ${email})`;
  } finally {
    await sql.end();
  }
  const {page, token} = await signedInSession(browser, email);
  const post = (path: string, data: unknown) => page.request.post(path, {headers: {authorization: `Bearer ${token}`, 'idempotency-key': randomUUID()}, data});
  const owner = await (await post('/api/people', {name: 'Avery Owner', email: `avery.${randomUUID().slice(0, 8)}@example.test`})).json();
  const ids: string[] = [];
  for (const n of [1, 2, 3]) {
    const created = await post('/api/apps', {name: `Fictional Plan App ${n}`, kind: 'saas', criticality: 'low', ownerId: owner.person.id});
    expect(created.status()).toBe(201);
    ids.push((await created.json()).app.id);
  }
  expect((await post(`/api/apps/${ids[2]}/archive`, {})).ok(), 'archive one app').toBe(true);
  await page.goto('/pricing');
  await expect(page.getByRole('heading', {level: 2, name: 'Free plan'})).toBeVisible();
  await expect(page.getByText(`2 of ${FREE_APPS}`, {exact: true})).toBeVisible();
  await fitsAndPassesAxeInBothThemes(page);
});

test('a leaver who holds only access: the hero says "1 item to remove" and offers no hand-over', async ({browser}) => {
  const {page, token} = await signedInSession(browser, await freshWorkspaceAdmin());
  const headers = {authorization: `Bearer ${token}`};
  const post = async (path: string, data: unknown) => {
    const response = await page.request.post(path, {headers: {...headers, 'idempotency-key': randomUUID()}, data});
    expect(response.ok(), path).toBe(true);
    return response.json();
  };
  const lee = (await post('/api/people', {name: 'Lee Leaver', email: `lee.${randomUUID().slice(0, 8)}@example.test`})).person.id as string;
  const avery = (await post('/api/people', {name: 'Avery Owner', email: `avery.${randomUUID().slice(0, 8)}@example.test`})).person.id as string;
  const app = (await post('/api/apps', {name: 'Harbour Portal', kind: 'saas', ownerId: avery})).app.id as string;
  await post(`/api/apps/${app}/access`, {personId: lee, note: 'Contributor on a fictional resource group'});
  const left = await page.request.patch(`/api/people/${lee}`, {headers: {...headers, 'idempotency-key': randomUUID()}, data: {status: 'left', leftOn: '2026-12-01'}});
  expect(left.ok(), 'mark left').toBe(true);

  await page.goto(`/settings/people/${lee}`);
  await expect(page.getByText('1 item to remove', {exact: true})).toBeVisible();
  await expect(page.getByText('0 of 1 done', {exact: true})).toBeVisible();
  await expect(page.getByText('1 access to remove', {exact: false})).toBeVisible();
  await expect(page.getByRole('button', {name: 'Hand all over to one person'})).toHaveCount(0);
  await fitsAndPassesAxeInBothThemes(page);
});
