import {randomUUID} from 'node:crypto';
import {expect, test} from '@playwright/test';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/** [98] Governance › CIMA › Contracts: an Admin records an agreement with a provider, sees its notice deadline first, reviews a clause and renews it. Fictional names only. */

test('an Admin records an agreement expiring 31 Dec 2027 with 60 days’ notice, sees the 1 Nov deadline first, records a missing regulator-access clause, and a new version keeps that review', async ({page}) => {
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

  // The agreement is with one of the entity's providers ([97]).
  await page.getByRole('link', {name: 'Providers', exact: true}).click();
  await page.getByRole('button', {name: 'Add provider'}).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'Legal name'}).fill('Northwind Cloud Ltd');
  await dialog.getByRole('button', {name: 'Add provider'}).click();
  await expect(dialog).toBeHidden();

  await page.getByRole('link', {name: 'Contracts', exact: true}).click();
  await expect(page).toHaveURL(/\/contracts$/);
  await expect(page.getByRole('heading', {level: 2, name: 'No agreements recorded yet'})).toBeVisible();
  await expectNoAxeViolations(page);

  // Add an agreement (the one primary action): 31 Dec 2027 with 60 days' notice.
  await page.getByRole('button', {name: 'Add agreement'}).click();
  dialog = page.getByRole('dialog');
  // A searchable Selector is a button that opens a list (as the Owner picker in add-archive.e2e.ts).
  await dialog.getByRole('button', {name: /^Provider/}).click();
  await page.getByRole('option', {name: 'Northwind Cloud Ltd'}).click();
  await dialog.getByRole('textbox', {name: 'Title'}).fill('Northwind master services agreement');
  await dialog.getByRole('combobox', {name: /^Ends or renews/}).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('2027-12-31');
  await page.keyboard.press('Tab');
  await dialog.getByRole('spinbutton', {name: /Notice period \(days\)/}).fill('60');
  await page.keyboard.press('Tab');
  await expectNoAxeViolations(page);
  await dialog.getByRole('button', {name: 'Add agreement'}).click();
  await expect(dialog).toBeHidden();

  // The answer first: the notice deadline is 1 Nov, and the reminders count back from it.
  await expect(page.getByRole('heading', {level: 2, name: 'Next notice deadline: 1 Nov 2027, Northwind master services agreement'})).toBeVisible();
  // en-GB writes September as "Sept".
  await expect(page.getByRole('cell', {name: '3 Aug 2027 (90 days before), 2 Sept 2027 (60 days before), 2 Oct 2027 (30 days before)'})).toBeVisible();
  await page.getByRole('link', {name: 'Northwind master services agreement'}).click();
  await expect(page).toHaveURL(/\/contracts\/[0-9a-f-]+$/);
  await expect(page.getByRole('heading', {level: 2, name: 'Notice deadline: 1 Nov 2027'})).toBeVisible();

  // A missing regulator-access clause is a gap; nobody approves their own reading, so no Approve button here.
  await page.getByRole('button', {name: 'Record Audit and regulator access'}).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', {name: 'In the contract'}).click();
  await page.getByRole('option', {name: 'Missing', exact: true}).click();
  await dialog.getByRole('textbox', {name: /Page reference/}).fill('Schedule 4, p. 22');
  await dialog.getByRole('button', {name: 'Record clause'}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('table', {name: 'Clauses in version 1'})).toContainText('Missing from the contract');
  await expect(page.getByRole('button', {name: /^Approve /})).toHaveCount(0);

  // A new version starts its own review; version 1 keeps the one recorded.
  await page.getByRole('button', {name: 'Record a new version'}).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', {name: 'Record version'}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', {level: 2, name: 'Version 1 (earlier)'})).toBeVisible();
  await expect(page.getByRole('table', {name: 'Clauses in version 1'})).toContainText('Schedule 4, p. 22');
  await expect(page.getByRole('table', {name: 'Clauses in version 2'})).not.toContainText('Missing from the contract');
  await expectNoAxeViolations(page);

  await page.getByRole('link', {name: 'All contracts'}).click();
  await page.setViewportSize({width: 360, height: 780});
  await page.reload();
  await expectNoHorizontalScroll(page);
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'cima-contracts');
});
