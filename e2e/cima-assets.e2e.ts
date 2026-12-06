import {randomUUID} from 'node:crypto';
import {expect, test, type Page} from '@playwright/test';
import {expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/** [96] Governance › CIMA › Assets: import a CSV with a mapped column, a broken row and a row left out; the saved asset shows its gap. Fictional names only. */

const tabLink = (page: Page, name: string) => page.getByRole('navigation').filter({has: page.getByRole('link', {name: 'Controls', exact: true})}).getByRole('link', {name, exact: true});

async function addEntity(page: Page): Promise<void> {
  const name = `Seagrape Trust ${randomUUID().slice(0, 6)} Ltd`;
  await page.goto('/governance/cima');
  await page.getByRole('button', {name: 'Add legal entity'}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'Legal name'}).fill(name);
  await dialog.getByRole('combobox', {name: 'Licence type'}).click();
  await page.getByRole('option', {name: 'Corporate services'}).click();
  await dialog.getByRole('button', {name: 'Add legal entity'}).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('link', {name}).click();
  await expect(page.getByRole('heading', {level: 1, name})).toBeVisible();
}

test('an Admin imports assets from a CSV: maps a column, sees the broken row, leaves one row out, and the saved critical asset shows its missing recovery objective', async ({page}) => {
  const suffix = randomUUID().slice(0, 6);
  const critical = `Tidewater Ledger ${suffix}`;
  const leftOut = `Lagoon Badges ${suffix}`;
  await addEntity(page);
  await tabLink(page, 'Assets').click();
  await expect(page.getByRole('heading', {name: 'No assets yet', exact: true})).toBeVisible();

  await page.getByRole('button', {name: 'Import from CSV'}).click();
  const dialog = page.getByRole('dialog', {name: 'Import assets'});
  const file = [
    'Application,kind,criticality,owner_name,owner_email,rto_hours',
    `${critical},saas,critical,Rowan Reef ${suffix},rowan.${suffix}@example.test,`,
    `Coral Payroll ${suffix},saas,high,Rowan Reef ${suffix},rowan.${suffix}@example.test,soon`,
    `${leftOut},physical,low,Rowan Reef ${suffix},rowan.${suffix}@example.test,48`,
  ].join('\n');
  await dialog.locator('input[type=file]').setInputFiles({name: 'assets.csv', mimeType: 'text/csv', buffer: Buffer.from(file)});
  // The file names its first column "Application": the person maps it to name.
  await dialog.getByRole('combobox', {name: 'Application'}).click();
  await page.getByRole('option', {name: 'name', exact: true}).click();
  await expectNoAxeViolations(page);
  await dialog.getByRole('button', {name: 'Check file'}).click();
  await expect(dialog.getByRole('row').filter({hasText: `Coral Payroll ${suffix}`})).toContainText('Cannot import: RTO must be whole hours');
  await dialog.getByRole('checkbox', {name: 'Save line 4'}).uncheck();
  await expectNoAxeViolations(page);
  await dialog.getByRole('button', {name: 'Import 1 row'}).click();
  await expect(dialog).toBeHidden();

  const row = page.getByRole('row').filter({hasText: critical});
  await expect(row).toContainText('Critical, without RTO and RPO');
  await expect(page.getByRole('link', {name: leftOut})).toHaveCount(0);
  await expect(page.getByRole('heading', {level: 2, name: /1 asset has gaps, of 1/})).toBeVisible();
  await expectNoAxeViolations(page);
  await expectNoHorizontalScroll(page);
});
