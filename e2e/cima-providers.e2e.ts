import {randomUUID} from 'node:crypto';
import {expect, test} from '@playwright/test';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/**
 * [97] Governance › CIMA › Providers: an Admin records a provider and a material arrangement, sees its gaps, [99] records
 * an area of its due diligence, terminates it and is asked for evidence. Fictional names only.
 */

test('an Admin records a provider and a material arrangement, sees what is missing first, and terminating it asks for exit and data-return evidence', async ({page}) => {
  const entity = `Harbour Trust ${randomUUID().slice(0, 6)} Ltd`;
  await page.goto('/governance/cima');
  await page.getByRole('button', {name: 'Add legal entity'}).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'Legal name'}).fill(entity);
  await dialog.getByRole('combobox', {name: 'Licence type'}).click();
  await page.getByRole('option', {name: 'Corporate services'}).click();
  await dialog.getByRole('button', {name: 'Add legal entity'}).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('link', {name: entity}).click();
  await page.getByRole('link', {name: 'Providers', exact: true}).click();
  await expect(page).toHaveURL(/\/providers$/);
  await expect(page.getByRole('heading', {level: 2, name: 'No outsourcing arrangements recorded yet'})).toBeVisible();
  await expectNoAxeViolations(page);

  // Add a provider (the one primary action), then open it.
  await page.getByRole('button', {name: 'Add provider'}).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'Legal name'}).fill('Northwind Cloud Ltd');
  await dialog.getByRole('button', {name: 'Add provider'}).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('link', {name: 'Northwind Cloud Ltd'}).first().click();
  await expect(page).toHaveURL(/\/providers\/[0-9a-f-]+$/);

  // A material arrangement with no contract and no due diligence shows both gaps.
  await page.getByRole('button', {name: 'Add arrangement'}).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'Service'}).fill('Hosting of the client portal');
  await dialog.getByRole('combobox', {name: 'Materiality'}).click();
  await page.getByRole('option', {name: 'Material', exact: true}).click();
  await dialog.getByRole('textbox', {name: 'Why'}).fill('Holds client data');
  await expectNoAxeViolations(page);
  await dialog.getByRole('button', {name: 'Add arrangement'}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('No contract, Due diligence not complete')).toBeVisible();

  // [99] Due diligence is recorded area by area in its own panel; it cannot be marked reviewed until all nine are.
  const dueDiligence = page.getByRole('table', {name: 'Due diligence areas for Hosting of the client portal'});
  await expect(dueDiligence.getByText('Not recorded')).toHaveCount(9);
  await expect(page.getByRole('button', {name: 'Mark reviewed'})).toBeDisabled();
  await page.getByRole('button', {name: 'Record security'}).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', {name: 'Found'}).click();
  await page.getByRole('option', {name: 'Satisfactory', exact: true}).click();
  await dialog.getByRole('button', {name: 'Record', exact: true}).click();
  await expect(dialog).toBeHidden();
  await expect(dueDiligence.getByText('Not recorded')).toHaveCount(8);
  await expect(page.getByText('In progress', {exact: true}).first()).toBeVisible();

  // Terminating keeps it and asks for the exit and data-return evidence.
  await page.getByRole('button', {name: 'Terminate Hosting of the client portal'}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Terminate'}).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByText('No exit evidence, No data-return evidence')).toBeVisible();
  await expect(page.getByRole('cell', {name: /terminated an arrangement with/})).toBeVisible();

  // Back on the tab, what is missing comes first, with the register's export beside it.
  await page.getByRole('link', {name: 'All providers'}).click();
  await expect(page.getByRole('heading', {level: 2, name: '1 arrangement is missing something'})).toBeVisible();
  await expect(page.getByRole('button', {name: 'Export register (CSV)'})).toBeVisible();
  // The due diligence step scrolled the provider page, and a reload keeps the scroll: start the phone check from the
  // top, as a person opening the tab does, so the top bar is not under the sticky phone header when axe measures it.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.setViewportSize({width: 360, height: 780});
  await page.reload();
  await expectNoHorizontalScroll(page);
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'cima-providers');
});
