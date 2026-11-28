import {randomUUID} from 'node:crypto';
import {expect, test, type APIRequestContext} from '@playwright/test';
import {expectNoAxeViolations} from './helpers';

/** ADV-33: adversarial review of [33] score snapshots, kept as a regression test (seeded demo data, outside sources blocked). */

const API = {authorization: `Bearer ${process.env.APP_REGISTER_API_KEY}`};
const SHOTS = process.env.ADV_SHOTS_DIR ?? 'e2e-artifacts/screenshots';

type AppRow = {id: string; name: string; health: {score: number | null}};
type Event = {action: string; appName: string | null; fromValue: string | null; toValue: string | null; note: string | null};

async function appByName(request: APIRequestContext, name: string): Promise<AppRow> {
  const {apps} = (await (await request.get('/api/apps', {headers: API})).json()) as {apps: AppRow[]};
  const app = apps.find((row) => row.name === name);
  if (!app) throw new Error(`no active app named ${name}`);
  return app;
}

async function scoreEvents(request: APIRequestContext, appId: string): Promise<Event[]> {
  const {events} = (await (await request.get(`/api/audit-events?appId=${appId}&limit=50`, {headers: API})).json()) as {events: Event[]};
  return events.filter((event) => event.action === 'app.score_changed');
}

test('ADV33-E1 a typed vulnerability moves the score: the Activity tab shows the change from the score shown before, once, with its reason', async ({page, request}) => {
  const before = await appByName(request, 'Northwind Portal');
  const added = await request.post(`/api/apps/${before.id}/dependencies`, {
    headers: {...API, 'idempotency-key': randomUUID()},
    data: {name: 'adv33-widget', currentVersion: '1.0.0', vulnerabilities: ['CVE-2026-3333']},
  });
  expect(added.status(), await added.text()).toBe(201);
  const after = await appByName(request, 'Northwind Portal');
  const events = await scoreEvents(request, before.id);

  await page.goto(`/applications/${before.id}?tab=activity`);
  const panel = page.getByRole('heading', {level: 2, name: 'Activity'}).locator('xpath=ancestor::*[3]');
  await expect(panel).toBeVisible();
  await page.screenshot({path: `${SHOTS}/adv33-activity-1280.png`, fullPage: true});
  const text = await panel.innerText();
  await expectNoAxeViolations(page);

  expect(events.length, 'one score-change event').toBeGreaterThan(0);
  const [latest] = events;
  // The seeded score existed before this edit: the event must say where it moved from, not "none".
  expect(latest.fromValue, 'from the score the app showed before the edit').toBe(String(before.health.score));
  // The note is part of the summary line and is printed again on the date line under it.
  const occurrences = text.split(latest.note ?? '<no note>').length - 1;
  expect(occurrences, `the reason "${latest.note}" appears once in the Activity tab`).toBe(1);
  expect(latest.note).toMatch(/^Dependencies edited: new: .*adv33-widget/);
});
