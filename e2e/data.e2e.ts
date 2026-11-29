import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect, test} from '@playwright/test';
import {E2E} from './e2e-config';
import {captureAtAllWidths, expectNoAxeViolations} from './helpers';

/** [41] Settings › Data: export everything as a ZIP, read the retention policy, and remove a leaver's personal data. Fictional data only. */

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
