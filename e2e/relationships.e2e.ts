import {expect, test} from '@playwright/test';
import {captureAtAllWidths, expectNoAxeViolations} from './helpers';

/** [44] A verified relationship recorded on one application shows on both: "Depends on" here, "Used by" there. Fictional data only. */

test('a person records that one application depends on another; it shows on both, with who entered it, as tables a keyboard reaches', async ({page}) => {
  await page.goto('/applications');
  await page.getByRole('link', {name: 'Staff Directory'}).first().click();
  await page.getByRole('tab', {name: 'Relationships'}).click();
  await page.getByRole('button', {name: 'Add relationship'}).click();
  const dialog = page.getByRole('dialog', {name: 'Add a relationship'});
  await dialog.getByRole('button', {name: /^Application/}).click();
  await page.getByRole('option', {name: 'Payroll Bridge'}).click();
  await dialog.getByLabel('What for (optional)').fill('Holiday balances');
  await dialog.getByRole('button', {name: 'Add relationship'}).click();
  const dependsOn = page.getByRole('table', {name: 'What this application depends on'});
  await expect(dependsOn.getByRole('row').filter({hasText: 'Payroll Bridge'})).toContainText('Entered by Morgan Admin');
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'app-relationships');

  await dependsOn.getByRole('link', {name: 'Payroll Bridge'}).click();
  await page.getByRole('tab', {name: 'Relationships'}).click();
  const usedBy = page.getByRole('table', {name: 'Applications that depend on this one'});
  await expect(usedBy.getByRole('row').filter({hasText: 'Staff Directory'})).toContainText('Holiday balances');
  // Reachable by keyboard: the link to the other application takes focus.
  await usedBy.getByRole('link', {name: 'Staff Directory'}).focus();
  await expect(usedBy.getByRole('link', {name: 'Staff Directory'})).toBeFocused();
});
