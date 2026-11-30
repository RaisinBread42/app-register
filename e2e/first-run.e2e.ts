import {expect, test} from '@playwright/test';
import {freshWorkspaceAdmin, signedInPage} from './fresh-workspace';
import {captureAtAllWidths, expectNoAxeViolations} from './helpers';

/**
 * [38] Journey E on a fresh, empty workspace: the value sentence and the two ways in, the three-step checklist,
 * then demo data loaded (labelled Demo on every page) and removed in one action. The run's main workspace holds
 * the seeded test data, so this test makes its own workspace and Admin straight in the throwaway e2e database.
 * Fictional data only.
 */

test('a fresh workspace explains the product, offers add or import, shows the checklist, and loads then removes demo data', async ({browser}) => {
  test.setTimeout(120_000);
  const page = await signedInPage(browser, await freshWorkspaceAdmin());

  await page.goto('/');
  await expect(page.getByText(/keeps every application your company buys or builds in one place/)).toBeVisible();
  await expect(page.getByRole('button', {name: '+ Add application'}).first()).toBeVisible();
  await expect(page.getByRole('button', {name: 'Import CSV'})).toBeVisible();
  await expect(page.getByText('0 of 3 done')).toBeVisible();
  for (const step of ['Add your applications', 'Connect sources', 'Configure notices']) {
    await expect(page.getByRole('link', {name: new RegExp(step)})).toBeVisible();
  }
  // An empty inventory is never shown as healthy.
  await expect(page.getByText(/^Nothing needs you today/)).toHaveCount(0);
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'first-run-overview');

  await page.goto('/notices');
  await expect(page.getByText('No applications yet, so nothing is watched')).toBeVisible();
  await captureAtAllWidths(page, 'first-run-notices');
  await page.goto('/applications');
  await expect(page.getByRole('button', {name: 'Import CSV'})).toBeVisible();
  await captureAtAllWidths(page, 'first-run-applications');

  await page.goto('/');
  await page.getByRole('button', {name: 'Load demo data'}).click();
  await expect(page.getByText('Demo data', {exact: true})).toBeVisible({timeout: 30_000});
  await expect(page.getByText('0 of 3 done')).toHaveCount(0);
  for (const path of ['/applications', '/notices', '/governance']) {
    await page.goto(path);
    await expect(page.getByText('Demo data', {exact: true}), path).toBeVisible();
  }
  await page.goto('/applications');
  await expect(page.getByRole('link', {name: 'Ledgerline'}).first()).toBeVisible();
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'demo-data-applications');

  await page.getByRole('button', {name: 'Remove demo data'}).click();
  await page.getByRole('alertdialog').getByRole('button', {name: 'Remove demo data'}).click();
  await expect(page.getByText('Demo data', {exact: true})).toHaveCount(0, {timeout: 30_000});
  await page.goto('/');
  await expect(page.getByText(/keeps every application your company buys or builds in one place/)).toBeVisible();

  await page.getByRole('button', {name: 'Dismiss'}).click();
  await expect(page.getByText('0 of 3 done')).toHaveCount(0);
  await page.reload();
  await expect(page.getByText('0 of 3 done')).toHaveCount(0);
  await page.context().close();
});
