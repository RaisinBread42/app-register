import {expect, test} from '@playwright/test';
import {captureAtAllWidths, expectNoAxeViolations} from './helpers';

/** [40] Settings › Notifications › Weekly digest: people opt in, a dry run lists who would get what, and the digest is turned on and off. */

const API = {authorization: `Bearer ${process.env.APP_REGISTER_API_KEY}`};

// The suites after this one expect the digest off with nobody on its list.
test.afterEach(async ({request}) => {
  await request.patch('/api/settings/digest', {headers: API, data: {isSendingEnabled: false, recipientIds: []}});
});

test('an Admin puts people on the weekly digest, sees who the next run would email, and turns it on; the section passes axe', async ({page}) => {
  await page.goto('/settings?section=notifications');
  await expect(page.getByRole('heading', {name: 'Weekly digest'})).toBeVisible();
  await expect(page.getByText(/Off: no digest is sent/)).toBeVisible();

  await page.getByRole('combobox', {name: 'Send the weekly digest to'}).click();
  await page.getByRole('option', {name: 'Avery Quinn'}).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', {name: 'Save digest settings'}).click();
  await expect(page.getByRole('button', {name: 'Save digest settings'})).toBeDisabled();

  await page.getByRole('button', {name: 'Run digest dry run'}).click();
  const plan = page.getByRole('table', {name: 'Who the next run would send the digest to'});
  await expect(plan.getByRole('row').filter({hasText: 'Avery Quinn'})).toBeVisible();
  await expect(page.getByText(/The next run covers/)).toBeVisible();

  await page.getByRole('button', {name: 'Turn digest on'}).click();
  await expect(page.getByText('On: the daily job sends the weekly digest.')).toBeVisible();
  await page.getByRole('tab', {name: 'Weekly digests'}).click();
  await expect(page.getByRole('table', {name: 'Weekly digests'})).toBeVisible();
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'settings-weekly-digest');
});
