import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {expect, test, type APIRequestContext} from '@playwright/test';
import {E2E} from './e2e-config';
import {expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/** As SCORE_HISTORY_SHOWN in src/lib/constants.ts: the latest changes an app's page shows. */
const SCORE_HISTORY_SHOWN = 50;

/** ADV45: adversarial review of [45] score history and the portfolio CSV (seeded fictional data, outside sources blocked). */

const API = {authorization: `Bearer ${process.env.APP_REGISTER_API_KEY}`};
const CHANGES = 60;

type AppRow = {id: string; name: string};

async function appByName(request: APIRequestContext, name: string): Promise<AppRow> {
  const {apps} = (await (await request.get('/api/apps', {headers: API})).json()) as {apps: AppRow[]};
  const app = apps.find((row) => row.name === name);
  if (!app) throw new Error(`no active app named ${name}`);
  return app;
}

/** The run's own throwaway database (scripts/e2e.sh needs DATABASE_URL). */
function sql(statement: string): void {
  execFileSync('psql', [process.env.DATABASE_URL ?? '', '-v', 'ON_ERROR_STOP=1', '-c', statement], {stdio: 'pipe'});
}

test('ADV45-E1: at 360 px the Activity tab with its score history has no horizontal page scroll and no axe violations', async ({page, request}) => {
  const app = await appByName(request, 'Staff Directory');
  await page.setViewportSize({width: 360, height: 780});
  await page.goto(`/applications/${app.id}?tab=activity`);
  await expect(page.getByRole('table', {name: 'Score history'})).toBeVisible();
  await page.screenshot({path: `${E2E.screenshotsDir}/adv45-activity-360.png`, fullPage: true});
  await expectNoHorizontalScroll(page);
  await expectNoAxeViolations(page);
});

test(`ADV45-E2 (decided: the latest ${SCORE_HISTORY_SHOWN}): an app with ${CHANGES} score changes: the Activity table lists the latest ${SCORE_HISTORY_SHOWN} and says so`, async ({page, request}) => {
  const owner = await request.post('/api/people', {headers: {...API, 'idempotency-key': randomUUID()}, data: {name: 'Adv Owner', email: `adv45-${randomUUID()}@example.test`}});
  const created = await request.post('/api/apps', {headers: {...API, 'idempotency-key': randomUUID()}, data: {name: `Adv45 Long ${randomUUID().slice(0, 8)}`, kind: 'in_house', ownerId: (await owner.json()).person.id}});
  expect(created.status(), await created.text()).toBe(201);
  const appId = (await created.json()).app.id as string;
  const added = await request.post(`/api/apps/${appId}/dependencies`, {headers: {...API, 'idempotency-key': randomUUID()}, data: {name: 'adv45-widget', currentVersion: '1.0.0', vulnerabilities: []}});
  expect(added.status(), await added.text()).toBe(201);
  const dependencyId = (await added.json()).dependency.id as string;
  for (let change = 1; change <= CHANGES; change++) {
    const vulnerabilities = change % 2 === 0 ? [] : [`CVE-2026-${String(4000 + change)}`];
    const patched = await request.patch(`/api/apps/${appId}/dependencies/${dependencyId}`, {headers: {...API, 'idempotency-key': randomUUID()}, data: {vulnerabilities}});
    expect(patched.status(), await patched.text()).toBe(200);
  }
  const {snapshots} = (await (await request.get(`/api/apps/${appId}/score-history`, {headers: API})).json()) as {snapshots: {reason: string}[]};
  const historyBytes = JSON.stringify(snapshots).length;

  await page.goto(`/applications/${appId}?tab=activity`);
  const rows = page.getByRole('table', {name: 'Score history'}).getByRole('row');
  await expect(rows).toHaveCount(SCORE_HISTORY_SHOWN + 1);
  await expect(page.getByText(`Showing the latest ${SCORE_HISTORY_SHOWN} changes.`, {exact: false})).toBeVisible();
  const overview = await (await request.get(`/applications/${appId}`)).text();
  const shipped = snapshots.filter((row) => overview.includes(row.reason.replaceAll('"', '\\"').slice(0, 60))).length;
  console.log(`ADV45-E2: ${snapshots.length} snapshots, ${historyBytes} bytes of history JSON; the Overview tab HTML is ${overview.length} bytes and holds ${shipped} reasons`);
  expect(snapshots.length).toBeGreaterThan(CHANGES);
});

test('ADV45-E3 (fixed): while demo data is loaded, Governance does not offer Portfolio CSV, as Applications does not offer Export CSV; the URL itself answers the refusal, not a 500', async ({page}) => {
  sql('update workspaces set demo_loaded_at = now()');
  try {
    await page.goto('/applications');
    await expect(page.getByRole('heading', {level: 1})).toBeVisible();
    const exportShown = await page.getByRole('button', {name: 'Export CSV'}).count();
    await page.goto('/governance');
    await expect(page.getByRole('heading', {level: 1, name: 'Governance'})).toBeVisible();
    const portfolioShown = await page.getByRole('button', {name: 'Portfolio CSV'}).count();
    const direct = await page.request.get('/governance/portfolio');
    console.log(`ADV45-E3: Export CSV shown ${exportShown}, Portfolio CSV shown ${portfolioShown}, the URL answered ${direct.status()}`);
    expect({exportShown, portfolioShown, status: direct.status(), says: (await direct.text()).slice(0, 40)}).toEqual({exportShown: 0, portfolioShown: 0, status: 400, says: expect.stringMatching(/^Demo data is fictional/)});
  } finally {
    sql('update workspaces set demo_loaded_at = null');
  }
});
