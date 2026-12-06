import {expect, test} from '@playwright/test';
import {captureAtAllWidths, expectNoAxeViolations} from './helpers';

/**
 * [86] Settings › Sources and syncing ([88]) › Azure subscriptions: what is read before anything is connected; a service principal
 * connected with fictional ids, its secret shown only by its last four characters; Azure cannot be reached here (the e2e
 * server blocks the outside network), so the card says it could not be read, never that nothing was found.
 */

const TENANT = '11111111-2222-4333-8444-555555555555';
const CLIENT = '66666666-7777-4888-9999-aaaaaaaaaaaa';
const SECRET = 'Fict~ional.Secret_e2e0123456789WXYZ';

test('an Admin sees what Azure sync reads, connects a Reader-only service principal, sees a failed read with its fix, and disconnects', async ({page}) => {
  await page.goto('/settings?section=sources');
  await expect(page.getByRole('heading', {name: 'Azure subscriptions'})).toBeVisible();
  await expect(page.getByText(/App Services, Function Apps, Container Apps and databases, with their runtime/)).toBeVisible();
  await expect(page.getByText(/give it the Reader role only/)).toBeVisible();

  await page.getByRole('button', {name: 'Connect Azure'}).click();
  const dialog = page.getByRole('dialog', {name: 'Connect Azure'});
  await dialog.getByLabel('Directory (tenant) ID').fill(TENANT);
  await dialog.getByLabel('Application (client) ID').fill(CLIENT);
  await dialog.getByLabel('Client secret value').fill(SECRET);
  await dialog.getByRole('button', {name: 'Connect Azure'}).click();

  await expect(page.getByText('Azure could not be read')).toBeVisible();
  await expect(page.getByText(/What was read before is kept; nothing is shown as safe/)).toBeVisible();
  await expect(page.getByText(`Tenant ${TENANT} · client ${CLIENT} · secret ending …WXYZ`, {exact: false})).toBeVisible();
  await expect(page.getByText(SECRET)).toHaveCount(0);
  await expect(page.getByText(/nothing found/i)).toHaveCount(0);
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'settings-azure');

  await page.getByRole('button', {name: 'Disconnect'}).click();
  await page.getByRole('alertdialog').getByRole('button', {name: 'Disconnect'}).click();
  await expect(page.getByRole('button', {name: 'Connect Azure'})).toBeVisible();
});
