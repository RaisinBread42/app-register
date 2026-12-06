import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect, test} from '@playwright/test';
import {E2E} from './e2e-config';
import {freshWorkspaceAdmin, signedInSession} from './fresh-workspace';
import {captureAtAllWidths, expectNoAxeViolations} from './helpers';

/**
 * [41] Settings › Data: export everything as a ZIP, read the retention policy, and remove a leaver's personal data.
 * [140] Before the removal is confirmed, it says how many approved CIMA inspection reports name the leaver and keep the
 * name. Fictional data only.
 */

const API = {authorization: `Bearer ${process.env.APP_REGISTER_API_KEY}`};

test('an Admin exports every record as a ZIP, and removes the name and email of someone who has left', async ({page, request}) => {
  const suffix = randomUUID().slice(0, 6);
  const person = (await (await request.post('/api/people', {headers: {...API, 'Idempotency-Key': randomUUID()}, data: {name: `Leaver ${suffix}`, email: `leaver.${suffix}@example.test`}})).json()).person;
  await request.patch(`/api/people/${person.id}`, {headers: {...API, 'Idempotency-Key': randomUUID()}, data: {status: 'left', leftOn: '2026-11-01'}});

  await page.goto('/settings?section=data');
  await expect(page.getByRole('heading', {name: 'How long records are kept'})).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', {name: 'Export all data'}).click()]);
  expect(download.suggestedFilename()).toMatch(/^app-register-export-\d{4}-\d{2}-\d{2}\.zip$/);
  const path = `${E2E.artifactsDir}/export.zip`;
  await download.saveAs(path);
  expect(readFileSync(path).subarray(0, 4).toString('hex')).toBe('504b0304');

  const row = page.getByRole('row').filter({hasText: `Leaver ${suffix}`});
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'settings-data');
  await row.getByRole('button', {name: 'Remove personal data'}).click();
  await page.getByRole('alertdialog').getByRole('button', {name: 'Remove personal data'}).click();
  await expect(row).toHaveCount(0);
  const leavers = (await (await request.get('/api/people?status=left', {headers: API})).json()).people as {id: string}[];
  expect(leavers.map((left) => left.id)).not.toContain(person.id);
});

test('before an Admin removes a leaver’s personal data, the confirmation says how many approved inspection reports keep their name, and nothing when none do', async ({browser, request}) => {
  test.setTimeout(120_000);
  const suffix = randomUUID().slice(0, 6);
  // A workspace of its own: its Admin generates a snapshot of the reports, a second Admin approves it.
  const {page, token} = await signedInSession(browser, await freshWorkspaceAdmin());
  const call = async (bearer: string, method: 'post' | 'patch', url: string, data?: unknown) => {
    const response = await request[method](url, {headers: {authorization: `Bearer ${bearer}`, 'Idempotency-Key': randomUUID()}, data});
    expect(response.ok(), `${method} ${url}: ${await response.text()}`).toBe(true);
    return response.json();
  };
  const reviewer = {email: `reviewer.${suffix}@example.test`, password: `reviewer-${randomUUID()}`};
  await call(token, 'post', '/api/users', {name: 'Riley Reviewer', ...reviewer, role: 'admin'});
  const reviewerToken = (await (await request.post('/api/sessions', {data: reviewer})).json()).token as string;
  const person = async (name: string) => (await call(token, 'post', '/api/people', {name, email: `${name.split(' ')[0].toLowerCase()}.${suffix}@example.test`})).person.id as string;
  const [dana, noor] = [await person('Dana Leaver'), await person('Noor Nowhere')];
  // Dana owns a risk while still active; the approved snapshot's risk register names her.
  const entity = (await call(token, 'post', '/api/cima/entities', {legalName: `Harbour Trust ${suffix} Ltd`, licenceType: 'corporate_services'})).entity.id;
  await call(token, 'post', `/api/cima/entities/${entity}/risks`, {title: 'Single hosting region', ownerId: dana});
  const snapshot = (await call(token, 'post', `/api/cima/entities/${entity}/report-snapshots`)).snapshot.id;
  await call(reviewerToken, 'post', `/api/cima/entities/${entity}/report-snapshots/${snapshot}/approve`);
  for (const id of [dana, noor]) {
    await call(token, 'patch', `/api/people/${id}`, {status: 'left', leftOn: '2026-11-01'});
  }

  await page.goto('/settings?section=data');
  await expect(page.getByText('Approved CIMA inspection reports are kept as they were approved, with the names they hold', {exact: false})).toBeVisible();
  const row = (name: string) => page.getByRole('row').filter({hasText: name});
  const confirmation = page.getByRole('alertdialog');

  // AC2: named in one approved snapshot: the confirmation says so, and that it keeps the name.
  await row('Dana Leaver').getByRole('button', {name: 'Remove personal data', exact: true}).click();
  await expect(confirmation).toContainText('1 approved CIMA inspection report snapshot holds their current name. It keeps it: approved reports are the regulator’s record.');
  await expectNoAxeViolations(page);
  await confirmation.getByRole('button', {name: 'Remove personal data', exact: true}).click();
  await expect(row('Dana Leaver')).toHaveCount(0);

  // Named in none: the confirmation says nothing about reports.
  await row('Noor Nowhere').getByRole('button', {name: 'Remove personal data', exact: true}).click();
  await expect(confirmation).toContainText('This cannot be undone.');
  await expect(confirmation).not.toContainText('approved');
  await confirmation.getByRole('button', {name: 'Cancel', exact: true}).click();
  await expect(row('Noor Nowhere')).toHaveCount(1);
});
