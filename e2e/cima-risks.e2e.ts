import {randomUUID} from 'node:crypto';
import {expect, test, type Locator, type Page} from '@playwright/test';
import {DEFAULT_ENTITY_TIME_ZONE} from '../src/lib/constants';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/**
 * [99] Governance › CIMA › Risks: an Admin records the approved risk tolerance, adds a risk scored likelihood × impact,
 * sees it escalated above the tolerance, and is not offered to approve their own assessment. Fictional names only.
 */

/** Adds an entity through the dialog, as an Admin does, and opens its Risks tab. */
async function openRisksTab(page: Page): Promise<void> {
  const name = `Coral Bay Fund ${randomUUID().slice(0, 6)} Ltd`;
  await page.goto('/governance/cima');
  await page.getByRole('button', {name: 'Add legal entity'}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'Legal name'}).fill(name);
  await dialog.getByRole('combobox', {name: 'Licence type'}).click();
  await page.getByRole('option', {name: 'Investment fund (mutual)'}).click();
  await dialog.getByRole('button', {name: 'Add legal entity'}).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('link', {name}).click();
  // The entity's tab strip is the navigation that holds its Controls tab.
  await page.getByRole('navigation').filter({has: page.getByRole('link', {name: 'Controls', exact: true})}).getByRole('link', {name: 'Risks', exact: true}).click();
  await expect(page).toHaveURL(/\/risks$/);
}

/** Today in the entity's time zone, the default one (YYYY-MM-DD): its dates are its own days. */
const entityToday = () => new Intl.DateTimeFormat('en-CA', {timeZone: DEFAULT_ENTITY_TIME_ZONE}).format(new Date());

/** Types into an Astryx date field, as a person does. */
async function typeInto(page: Page, field: Locator, value: string): Promise<void> {
  await field.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(value);
  await page.keyboard.press('Tab');
}

/** Picks an option from an Astryx selector in the dialog. */
async function choose(page: Page, dialog: Locator, label: string, option: string): Promise<void> {
  await dialog.getByRole('combobox', {name: label}).click();
  await page.getByRole('option', {name: option, exact: true}).click();
}

test('an Admin records the approved tolerance, adds a risk scored 4 × 5 = 20 that escalates above it, and cannot approve their own assessment', async ({page}) => {
  await openRisksTab(page);
  await expect(page.getByRole('heading', {name: 'No risks yet', exact: true})).toBeVisible();
  await expect(page.getByText('No approved risk tolerance', {exact: true})).toBeVisible();
  // The reassessment interval is labelled as the entity's policy, annual by default.
  await expect(page.getByText('Every 12 months, the product default')).toBeVisible();
  await expectNoAxeViolations(page);

  // Record the tolerance the board approved.
  await page.getByRole('button', {name: 'Record tolerance'}).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Approved risk tolerance', {exact: true}).fill('12');
  await typeInto(page, dialog.getByRole('combobox', {name: /^Approved on\b/}), entityToday());
  await dialog.getByRole('textbox', {name: 'Approval reference'}).fill('Board minute 2026-11');
  await dialog.getByRole('button', {name: 'Save policy'}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Residual score above 12 escalates')).toBeVisible();

  // Add a risk (the one primary action): inherent 4 × 5, residual 4 × 4.
  await page.getByRole('button', {name: 'Add risk'}).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'Risk'}).fill('Loss of the fund administrator');
  await choose(page, dialog, 'Inherent likelihood', '4');
  await choose(page, dialog, 'Inherent impact', '5');
  await choose(page, dialog, 'Residual likelihood', '4');
  await choose(page, dialog, 'Residual impact', '4');
  await choose(page, dialog, 'Treatment', 'Mitigate');
  await expectNoAxeViolations(page);
  await dialog.getByRole('button', {name: 'Add risk'}).click();
  await expect(dialog).toBeHidden();

  // Escalated first, with its score; what it is missing is listed; its assessor is not offered to approve it.
  await expect(page.getByText('1 risk is above the approved tolerance')).toBeVisible();
  await expect(page.getByRole('cell', {name: '4 × 5 = 20'})).toBeVisible();
  await expect(page.getByRole('cell', {name: '4 × 4 = 16'})).toBeVisible();
  await expect(page.getByText('Above tolerance', {exact: true})).toBeVisible();
  await expect(page.getByText('No accountable owner, No review date, Not approved')).toBeVisible();
  await expect(page.getByRole('button', {name: 'Approve Loss of the fund administrator'})).toHaveCount(0);

  await page.setViewportSize({width: 360, height: 780});
  await page.reload();
  await expectNoHorizontalScroll(page);
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'cima-risks');
});
