import {randomUUID} from 'node:crypto';
import {expect, test} from '@playwright/test';
import {captureAtAllWidths, expectNoAxeViolations} from './helpers';

/** [42] Settings › Monitoring sources › GitHub: what is read, before anything is connected; a token added, rotated and revoked. No real token, no call to GitHub. */

test('an Admin sees exactly what GitHub sync reads, adds a read-only token shown only by its last four characters, rotates it and revokes it', async ({page}) => {
  const suffix = randomUUID().slice(0, 4);
  await page.goto('/settings?section=sources');
  await expect(page.getByRole('heading', {name: 'GitHub'})).toBeVisible();
  await expect(page.getByText(/first of package-lock\.json or package\.json at its root/)).toBeVisible();
  await expect(page.getByText(/No code, issues or other files are read or stored/)).toBeVisible();

  await page.getByRole('button', {name: 'Add token'}).click();
  const dialog = page.getByRole('dialog', {name: 'Add a GitHub token'});
  await dialog.getByLabel('Label').fill(`Portal read-only ${suffix}`);
  await dialog.getByLabel('Token').fill(`github_pat_11FICTIONAL0000000000_e2e${suffix}wxyz`);
  await dialog.getByRole('button', {name: 'Add token'}).click();
  const row = page.getByRole('row').filter({hasText: `Portal read-only ${suffix}`});
  await expect(row).toContainText('…wxyz');
  await expect(page.getByText(`github_pat_11FICTIONAL0000000000_e2e${suffix}wxyz`)).toHaveCount(0);
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'settings-github');

  await row.getByRole('button', {name: 'Rotate'}).click();
  await page.getByRole('dialog').getByLabel('Token').fill(`github_pat_11FICTIONAL0000000000_e2e${suffix}rot1`);
  await page.getByRole('dialog').getByRole('button', {name: 'Replace token'}).click();
  await expect(row).toContainText('…rot1');

  await row.getByRole('button', {name: 'Revoke'}).click();
  await page.getByRole('alertdialog').getByRole('button', {name: 'Revoke'}).click();
  await expect(row).toContainText('Revoked');
});

test('an application with no linked repository offers the link form on its Dependencies tab', async ({page}) => {
  await page.goto('/applications');
  await page.getByRole('link', {name: 'Northwind Portal'}).first().click();
  await page.getByRole('tab', {name: /Dependencies/}).click();
  await expect(page.getByRole('heading', {name: 'GitHub repository'})).toBeVisible();
});
