import {randomUUID} from 'node:crypto';
import {expect, test, type APIRequestContext} from '@playwright/test';
import postgres from 'postgres';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/** ADV35 e2e, kept as regression tests: Settings › Notifications with real deliveries in every state. Fictional names, example.test addresses. */

const API = {authorization: `Bearer ${process.env.APP_REGISTER_API_KEY}`};
const SECTION = '/settings?section=notifications';

async function post(request: APIRequestContext, path: string, data?: unknown) {
  const response = await request.post(path, {headers: {...API, 'idempotency-key': randomUUID()}, data});
  expect(response.ok(), `${path} ${response.status()} ${await response.text()}`).toBe(true);
  return response.json();
}
async function patch(request: APIRequestContext, path: string, data: unknown) {
  const response = await request.patch(path, {headers: {...API, 'idempotency-key': randomUUID()}, data});
  return {status: response.status(), body: await response.json()};
}
const isoDaysFromToday = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

test.afterEach(async ({request}) => {
  await patch(request, '/api/settings/notifications', {isSendingEnabled: false, toOwner: true, toBackup: true, extraRecipientIds: []});
});

test('ADV35-E1: deliveries in every state (long names) pass axe, fit 360/768/1280, and Retry works from the keyboard', async ({page, request}) => {
  const tag = randomUUID().slice(0, 6);
  const owner = (await post(request, '/api/people', {name: `Bartholomew Featherstonehaugh-Worthington ${tag}`, email: `bart.${tag}@example.test`})).person;
  const backup = (await post(request, '/api/people', {name: `Philippa Montgomery-Abernathy ${tag}`, email: `pip.${tag}@example.test`})).person;
  const deadline = isoDaysFromToday(30);
  const app = (
    await post(request, '/api/apps', {name: `Contoso Enterprise Resource Planning Suite Cloud Edition ${tag}`, kind: 'saas', ownerId: owner.id, backupOwnerId: backup.id, noticeDeadline: deadline, renewalDate: isoDaysFromToday(75)})
  ).app;
  await post(request, '/api/notice-alerts/dry-run');
  expect((await patch(request, '/api/settings/notifications', {isSendingEnabled: true})).status).toBe(200);
  await post(request, '/api/notice-alerts/send');

  // Give the two deliveries the states a real provider would leave: one out of tries, one interrupted.
  const sql = postgres(process.env.DATABASE_URL!, {max: 1});
  await sql`update alert_deliveries set status = 'failed', attempts = 5, last_error = 'ProviderError', next_attempt_at = now() + interval '16 hours' where app_id = ${app.id} and person_id = ${owner.id}`;
  await sql`update alert_deliveries set status = 'interrupted', attempts = 1, last_error = 'Interrupted while sending: it may or may not have gone out' where app_id = ${app.id} and person_id = ${backup.id}`;
  await sql.end();

  await page.setViewportSize({width: 1280, height: 900});
  await page.goto(SECTION);
  const table = page.getByRole('table', {name: 'Reminder deliveries'});
  await expect(table.getByText('Failed').first()).toBeVisible();
  await expect(table.getByText('Interrupted').first()).toBeVisible();
  const failedDetail = await table.getByText(/5 tries/).first().textContent();
  await expectNoAxeViolations(page);
  for (const width of [360, 768]) {
    await page.setViewportSize({width, height: 900});
    await expectNoHorizontalScroll(page);
  }
  await captureAtAllWidths(page, 'adv35-notifications-deliveries');

  // Keyboard only: reach the first Retry and press Enter.
  await page.setViewportSize({width: 1280, height: 900});
  const retry = table.getByRole('button', {name: 'Retry'}).first();
  await expect(retry).toBeVisible();
  for (let i = 0; i < 60 && !(await retry.evaluate((element) => element === document.activeElement)); i++) {
    await page.keyboard.press('Tab');
  }
  await expect(retry, 'Retry is reachable with Tab').toBeFocused();
  await page.keyboard.press('Enter');
  await expect(table.getByText('Queued').first()).toBeVisible();
  expect(failedDetail ?? '', 'a delivery out of tries does not promise a next try').not.toMatch(/next try/);
});

test('ADV35-E2: after the recipients change, the old dry-run table is not left on screen as if it still applied', async ({page}) => {
  await page.goto(SECTION);
  await page.getByRole('button', {name: 'Run dry run'}).click();
  const planTable = page.getByRole('table', {name: 'What the next send would email'});
  await expect(planTable).toBeVisible();
  await page.getByRole('checkbox', {name: "Each application's backup owner"}).click();
  await page.getByRole('button', {name: 'Save recipients'}).click();
  await expect(page.getByText('No dry run since the recipients last changed.')).toBeVisible();
  await expect(planTable, 'the plan was for the old recipients').toBeHidden();
});

test('ADV35-E3: when an extra recipient leaves, the recipients form can still be saved', async ({page, request}) => {
  const tag = randomUUID().slice(0, 6);
  const leaver = (await post(request, '/api/people', {name: `Quentin Leaver ${tag}`, email: `q.${tag}@example.test`})).person;
  expect((await patch(request, '/api/settings/notifications', {extraRecipientIds: [leaver.id]})).status).toBe(200);
  expect((await patch(request, `/api/people/${leaver.id}`, {status: 'left', leftOn: isoDaysFromToday(0)})).status).toBe(200);
  await page.goto(SECTION);
  await page.getByRole('checkbox', {name: "Each application's backup owner"}).click();
  await page.getByRole('button', {name: 'Save recipients'}).click();
  await expect(page.getByText('No dry run since the recipients last changed.')).toBeVisible();
  await expect(page.getByText(/every recipient must be an active person/), 'saving is not refused because of a person who left').toHaveCount(0);
});
