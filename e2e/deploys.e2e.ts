import {randomUUID} from 'node:crypto';
import {expect, test} from '@playwright/test';
import {freshWorkspaceAdmin, signedInSession} from './fresh-workspace';
import {captureAtAllWidths, expectNoAxeViolations} from './helpers';

/**
 * [128] Deploys: an application's deploy history and when it was last deployed. A workspace of its own, so the history is
 * only this test's reports. Fictional data only.
 */

test('the Deploys tab: empty until a pipeline reports, then each deploy newest first with what it changed (a uat deploy changes nothing, and says how it differs from production), Last deployed in the header, and older deploys a page at a time', async ({browser}) => {
  test.setTimeout(120_000);
  const {page, token} = await signedInSession(browser, await freshWorkspaceAdmin());
  const headers = {authorization: `Bearer ${token}`};
  const post = async (path: string, data: unknown) => (await page.request.post(path, {headers: {...headers, 'idempotency-key': randomUUID()}, data})).json();
  const owner = await post('/api/people', {name: 'Avery Owner', email: `avery.${randomUUID().slice(0, 8)}@example.test`});
  const {app} = (await post('/api/apps', {name: 'Harbour Bookings', kind: 'in_house', ownerId: owner.person.id})) as {app: {id: string}};
  const report = (buildId: string, environment: string, packages: [string, string][]) =>
    page.request.post(`/api/apps/${app.id}/deploy-reports`, {headers, data: {buildId, environment, commit: '4be1d0c9a7f35e21', packages: packages.map(([name, version]) => ({ecosystem: 'npm', name, version}))}});

  // AC6: nothing reported yet: the tab says so and points to the deploy step; the header never makes a date up.
  await page.goto(`/applications/${app.id}?tab=deploys`);
  await expect(page.getByText('Last deployed: none reported')).toBeVisible();
  const panel = page.getByRole('tabpanel', {name: 'Deploys'});
  await expect(panel.getByRole('heading', {name: 'No deploys reported'})).toBeVisible();
  await expect(panel.getByRole('link', {name: 'Set up deploy reports'})).toHaveAttribute('href', '/settings?section=sources');

  expect((await report('411', 'production', [['left-pad', '1.3.0'], ['moment', '2.29.4']])).status()).toBe(201);
  expect((await report('412', 'uat', [['left-pad', '1.3.1']])).status()).toBe(201);
  expect((await report('413', 'production', [['left-pad', '1.3.0'], ['moment', '2.29.4']])).status()).toBe(201);

  // AC1 and AC3: newest first, a deploy that changed nothing is listed, and Last deployed names production first. The
  // history is read when the Deploys tab opens, from another tab too.
  await page.goto(`/applications/${app.id}`);
  await expect(page.getByText('Last deployed: production just now · uat just now')).toBeVisible();
  await page.getByRole('tab', {name: 'Deploys'}).click();
  const table = panel.getByRole('table', {name: 'Deploys of this application'});
  const rows = table.getByRole('row').filter({hasText: '4be1d0c'});
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('413');
  await expect(rows.nth(0)).toContainText('No package changes');
  // A uat deploy changes nothing ([85]); what it runs differently from production is said apart.
  await expect(rows.nth(1)).toContainText('uat');
  await expect(rows.nth(1)).toContainText('No package changes');
  await expect(rows.nth(1)).toContainText('Differs from production in 2 packages');
  await expect(rows.nth(2)).toContainText('2 added');
  await expect(table.getByRole('button', {name: 'Copy commit 4be1d0c'}).first()).toBeVisible();

  // AC2: a deploy opens to its changes, read from its facts; a uat deploy to how it differs from production. Every row
  // opens, one that changed nothing too, so the columns line up.
  await expect(table.getByRole('button', {name: 'Expand build 413 to production'})).toBeVisible();
  await table.getByRole('button', {name: 'Expand build 411 to production'}).click();
  await expect(table.getByText('added moment 2.29.4')).toBeVisible();
  await table.getByRole('button', {name: 'Expand build 412 to uat'}).click();
  await expect(table.getByText('runs left-pad 1.3.1 · production 1.3.0')).toBeVisible();
  await expect(table.getByText('production also has: moment 2.29.4')).toBeVisible();
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'app-deploys');

  // AC5: the latest 20, then older ones a page at a time.
  for (let build = 414; build <= 434; build += 1) {
    expect((await report(String(build), 'uat', [['left-pad', '1.3.1']])).status()).toBe(201);
  }
  await page.reload();
  await expect(table.getByRole('row').filter({hasText: '4be1d0c'})).toHaveCount(20);
  await panel.getByRole('link', {name: 'Older deploys'}).click();
  await expect(table.getByRole('row').filter({hasText: '4be1d0c'})).toHaveCount(4);
  await expect(table.getByRole('row').filter({hasText: '4be1d0c'}).last()).toContainText('411');
  await expect(panel.getByRole('link', {name: 'Older deploys'})).toHaveCount(0);
  await panel.getByRole('link', {name: 'Back to the newest'}).click();
  await expect(table.getByRole('row').filter({hasText: '4be1d0c'}).first()).toContainText('434');
  await page.context().close();
});
