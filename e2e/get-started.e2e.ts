import {expect, test} from '@playwright/test';
import {freshWorkspaceAdmin, signedInPage} from './fresh-workspace';
import {captureAtAllWidths, expectNoAxeViolations} from './helpers';

/**
 * [84] Connect sources and bulk review on a fresh workspace: the checklist leads to "Where are your apps?", a GitHub
 * token with an organisation shows its card as connected, and a find that cannot reach GitHub says which source it
 * could not read, never "nothing found". The outside network is blocked here; fictional names and tokens only.
 */

test('an Admin connects a GitHub organisation, finds applications, and a source that cannot be read says so; the review is empty', async ({browser}) => {
  test.setTimeout(120_000);
  const page = await signedInPage(browser, await freshWorkspaceAdmin());

  await page.goto('/');
  await page.getByRole('link', {name: /Add your applications/}).click();
  await expect(page.getByRole('heading', {name: 'Where are your apps?'})).toBeVisible();
  for (const source of ['GitHub organisation', 'Azure DevOps', 'Azure subscriptions', 'Microsoft Entra ID', 'Spreadsheet (CSV)', 'Ask your AI assistant']) {
    await expect(page.getByRole('heading', {name: source})).toBeVisible();
  }
  await expect(page.getByRole('button', {name: 'Find my applications in 0 sources'})).toBeDisabled();
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'get-started-empty');

  await page.goto('/settings?section=sources');
  await page.getByRole('button', {name: 'Add token'}).first().click();
  const dialog = page.getByRole('dialog', {name: 'Add a GitHub token'});
  await dialog.getByLabel('Label').fill('Harbour org read-only');
  await dialog.getByLabel('Token').fill('github_pat_11FICTIONAL0000000000_e2eharbourwxyz');
  await dialog.getByLabel('Organisation').fill('harbour-digital');
  await dialog.getByRole('button', {name: 'Add token'}).click();
  await expect(page.getByRole('row').filter({hasText: 'Harbour org read-only'})).toContainText('harbour-digital');

  await page.goto('/get-started');
  await expect(page.getByText('Connected', {exact: true})).toBeVisible();
  await expect(page.getByText('harbour-digital', {exact: true})).toBeVisible();
  await page.getByRole('button', {name: 'Find my applications in 1 source'}).click();
  await expect(page.getByText('Could not read one source')).toBeVisible({timeout: 30_000});
  await expect(page.getByText(/GitHub \(harbour-digital\)/)).toBeVisible();
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'get-started-connected');

  await page.getByRole('button', {name: 'Review what was found'}).click();
  await expect(page.getByRole('heading', {name: 'Nothing waiting to add'})).toBeVisible();
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'get-started-review-empty');
});
