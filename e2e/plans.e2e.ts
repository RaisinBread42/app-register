import {randomUUID} from 'node:crypto';
import {expect, test} from '@playwright/test';
import postgres from 'postgres';
import {freshWorkspaceAdmin, signedInSession} from './fresh-workspace';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/**
 * [83] The free plan in the browser: a free workspace with all 10 applications shows the calm upgrade card (mockup 7)
 * with its one primary, Add and Import wait, and "See the paid plan" opens the pricing page with "Contact us to upgrade";
 * at its one connected source, Settings › Sources shows the same card and Add token waits.
 * A workspace of its own, so the run's seeded workspace (from before plans, so unlimited) is untouched. Fictional data only.
 */

const FREE_LIMIT = 10;

test('[83] at the free plan limit the upgrade card leads to the pricing page, and the API refuses the 11th app with a code', async ({browser}) => {
  test.setTimeout(120_000);
  const email = await freshWorkspaceAdmin();
  const sql = postgres(process.env.DATABASE_URL!, {max: 1, onnotice: () => {}});
  try {
    await sql`update workspaces set plan = 'free' where id = (select m.workspace_id from memberships m join users u on u.id = m.user_id where u.email = ${email})`;
  } finally {
    await sql.end();
  }
  const {page, token} = await signedInSession(browser, email);
  const headers = {authorization: `Bearer ${token}`};
  const post = (path: string, data: unknown) => page.request.post(path, {headers: {...headers, 'idempotency-key': randomUUID()}, data});
  const owner = await (await post('/api/people', {name: 'Avery Owner', email: `avery.${randomUUID().slice(0, 8)}@example.test`})).json();
  for (let n = 1; n <= FREE_LIMIT; n += 1) {
    expect((await post('/api/apps', {name: `Fictional App ${n}`, kind: 'saas', criticality: 'low', ownerId: owner.person.id})).status()).toBe(201);
  }
  const refused = await post('/api/apps', {name: 'One Too Many', kind: 'saas', criticality: 'low', ownerId: owner.person.id});
  expect(refused.status()).toBe(403);
  expect((await refused.json()).code).toBe('plan-limit-apps');

  await page.goto('/applications');
  await expect(page.getByText('You are using all 10 applications of the free plan')).toBeVisible();
  await expect(page.getByRole('progressbar', {name: 'Applications used'})).toBeVisible();
  await expect(page.getByRole('button', {name: 'Add application'})).toBeDisabled();
  await expect(page.getByRole('button', {name: 'Import CSV'})).toBeDisabled();
  await expectNoAxeViolations(page);
  await expectNoHorizontalScroll(page);
  await captureAtAllWidths(page, 'plans-upgrade');

  await page.getByRole('link', {name: 'See the paid plan'}).click();
  await expect(page).toHaveURL(/\/pricing$/);
  await expect(page.getByRole('heading', {name: 'Plans'})).toBeVisible();
  await expect(page.getByText('Up to 10 active applications')).toBeVisible();
  await expect(page.getByText('This workspace is on the free plan: 10 of 10 applications')).toBeVisible();
  const contact = page.getByRole('link', {name: 'Contact us to upgrade'});
  await expect(contact).toHaveAttribute('href', /^mailto:sales@example\.test\?subject=/);
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'plans-pricing');

  // The free plan's one connected source: Settings › Sources shows the same card, and Add token waits.
  const source = await post('/api/settings/source-credentials', {label: 'Read-only portal', token: 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop'});
  expect(source.status()).toBe(201);
  await page.goto('/settings?section=sources');
  await expect(page.getByText("You are using the free plan's 1 connected source")).toBeVisible();
  await expect(page.getByRole('link', {name: 'See the paid plan'})).toBeVisible();
  for (const add of await page.getByRole('button', {name: 'Add token'}).all()) {
    await expect(add).toBeDisabled();
  }
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'plans-sources');
});
