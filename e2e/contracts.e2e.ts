import {expect, test} from '@playwright/test';
import {captureAtAllWidths, expectNoAxeViolations} from './helpers';

/** [34] The Licences tab (Journey D): the contract, its worked-out deadline, a decision, and the history of both. */

test('a contract saved on the Licences tab shows its deadline worked out in its time zone; a passed deadline is overdue until a decision is recorded', async ({page}) => {
  await page.goto('/applications');
  await page.getByRole('link', {name: 'Room Booker'}).first().click();
  await page.getByRole('tab', {name: 'Licences'}).click();
  const contract = page.getByRole('heading', {name: 'Contract and deadlines'}).locator('xpath=ancestor::*[contains(@class, "astryx-card")][1]');
  await contract.getByRole('button', {name: /^(Add|Edit) contract$/}).click();

  const dialog = page.getByRole('dialog');
  // A renewal 10 days from now with 30 days' notice: the deadline has already passed.
  const renewal = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
  await dialog.getByLabel('Renewal date', {exact: true}).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(renewal);
  await page.keyboard.press('Tab');
  await dialog.getByRole('spinbutton', {name: 'Notice period (days)'}).fill('30');
  await page.keyboard.press('Tab');
  await expect(dialog.getByText(/^Cancellation deadline: .*, end of day UTC \(the renewal date minus 30 days\)/)).toBeVisible();
  await expectNoAxeViolations(page);
  await dialog.getByRole('button', {name: 'Save contract'}).click();
  await expect(dialog).toBeHidden();

  await expect(page.getByText(/The cancellation deadline passed on .* with no decision/)).toBeVisible();
  await expect(page.getByRole('table', {name: 'Contract history'}).getByRole('row')).not.toHaveCount(1);

  await contract.getByRole('button', {name: 'Record decision'}).click();
  await dialog.getByRole('textbox', {name: /Note/}).fill('Renewing for one more year; budget approved');
  await dialog.getByRole('button', {name: 'Record decision'}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(/with no decision/)).toHaveCount(0);
  await expect(page.getByRole('table', {name: 'Contract decisions'})).toContainText('Renewing for one more year');
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'licences-contract');
});
