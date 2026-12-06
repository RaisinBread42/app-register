import {expect, test} from '@playwright/test';
import {captureAtAllWidths, expectNoAxeViolations} from './helpers';

/**
 * [87] Settings › Sources and syncing ([88]) › Microsoft Entra ID: what is read and which permissions it needs, connecting an
 * app registration (the secret shown only by its last four characters), and a read that cannot reach Microsoft showing
 * as "could not check", never as "nothing found". The outside network is blocked here; fictional ids only.
 */

const SECRET = 'Fictional~Secret.Value_e2e0123456789WXYZ';

test('an Admin connects Entra ID; a read that cannot reach Microsoft says it could not check; the secret is replaced and the connection removed', async ({page}) => {
  await page.goto('/settings?section=sources');
  await expect(page.getByRole('heading', {name: 'Microsoft Entra ID'})).toBeVisible();
  await expect(page.getByText(/Only the counts are kept: never who signed in/)).toBeVisible();
  await expect(page.getByText(/Application\.Read\.All and AuditLog\.Read\.All, grant admin consent/)).toBeVisible();

  await page.getByRole('button', {name: 'Connect', exact: true}).click();
  const dialog = page.getByRole('dialog', {name: 'Connect Microsoft Entra ID'});
  await dialog.getByLabel('Directory (tenant) ID').fill('11111111-2222-4333-8444-555555555555');
  await dialog.getByLabel('Application (client) ID').fill('99999999-8888-4777-8666-555555555555');
  await dialog.getByLabel('Client secret value').fill(SECRET);
  await dialog.getByRole('button', {name: 'Connect'}).click();
  await expect(page.getByText(/secret ending …WXYZ/)).toBeVisible();
  await expect(page.getByText(SECRET)).toHaveCount(0);
  await expect(page.getByText('Not read yet').first()).toBeVisible();

  await page.getByRole('button', {name: 'Check now'}).click();
  await expect(page.getByText('Could not check Microsoft Entra ID yet')).toBeVisible();
  // [88] The Connected sources table and the card both say so.
  await expect(page.getByText('Failing', {exact: true})).toHaveCount(2);
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'settings-entra');

  // The card's own Replace secret ([88] the failing banner above has one too). [88] A cancelled edit is never kept: the
  // dialog opens again on the connected tenant, so it cannot be saved later as a tenant change.
  await page.getByRole('button', {name: 'Replace secret'}).last().click();
  await page.getByRole('dialog').getByLabel('Directory (tenant) ID').fill('33333333-4444-4555-8666-777777777777');
  await page.getByRole('dialog').getByRole('button', {name: 'Cancel'}).click();
  await page.getByRole('button', {name: 'Replace secret'}).last().click();
  await expect(page.getByRole('dialog').getByLabel('Directory (tenant) ID')).toHaveValue('11111111-2222-4333-8444-555555555555');
  await page.getByRole('dialog').getByLabel('Client secret value').fill('Fictional~Secret.Value_e2e9876543210ABCD');
  await page.getByRole('dialog').getByRole('button', {name: 'Replace secret'}).click();
  await expect(page.getByText(/secret ending …ABCD/)).toBeVisible();

  await page.getByRole('button', {name: 'Disconnect'}).click();
  await page.getByRole('alertdialog').getByRole('button', {name: 'Disconnect'}).click();
  await expect(page.getByRole('button', {name: 'Connect', exact: true})).toBeVisible();
});
