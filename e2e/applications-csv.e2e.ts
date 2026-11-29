import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect, test, type Page} from '@playwright/test';
import {E2E} from './e2e-config';
import {expectNoAxeViolations} from './helpers';

/** [39] Import applications from CSV (a dry run first) and export them, from the Applications page. Fictional data only. */

const HEADER = 'name,kind,supplier,owner_name,owner_email,cost';

async function pick(page: Page, name: string, text: string) {
  await page.getByRole('dialog').locator('input[type=file]').setInputFiles({name, mimeType: 'text/csv', buffer: Buffer.from(text)});
}

test('a CSV with a bad row is checked first and shows the problem; the fixed file imports, and the new applications are listed', async ({page}) => {
  const suffix = randomUUID().slice(0, 6);
  const good = `CSV Drive ${suffix}`;
  await page.goto('/applications');
  await page.getByRole('button', {name: 'Import CSV'}).click();
  const dialog = page.getByRole('dialog', {name: 'Import applications'});
  await expect(dialog).toBeVisible();
  await expectNoAxeViolations(page);

  await pick(page, 'apps.csv', [HEADER, `${good},saas,Fabrikam,Blake Import ${suffix},blake.${suffix}@example.test,1200.50`, `CSV Broken ${suffix},spaceship,Acme,,blake.${suffix}@example.test,`].join('\n'));
  await dialog.getByRole('button', {name: 'Check file'}).click();
  await expect(dialog.getByText('1 row has a problem')).toBeVisible();
  await expect(dialog.getByRole('row').filter({hasText: `CSV Broken ${suffix}`})).toContainText('Cannot import: Unknown app kind: spaceship');
  await expect(dialog.getByRole('button', {name: 'Check file'})).toBeVisible();

  await pick(page, 'apps.csv', [HEADER, `${good},saas,Fabrikam,Blake Import ${suffix},blake.${suffix}@example.test,1200.50`].join('\n'));
  await dialog.getByRole('button', {name: 'Check file'}).click();
  await expect(dialog.getByText(/1 to add, 0 to update, 0 to skip\. 1 person is added to People/)).toBeVisible();
  await expectNoAxeViolations(page);
  await dialog.getByRole('button', {name: 'Import 1 application'}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Imported: 1 added, 0 updated, 0 skipped.').first()).toBeVisible();
  await expect(page.getByRole('link', {name: good})).toBeVisible();
});

test('Export CSV downloads every active application with the stable header', async ({page}) => {
  await page.goto('/applications');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', {name: 'Export CSV'}).click()]);
  expect(download.suggestedFilename()).toMatch(/^applications-\d{4}-\d{2}-\d{2}\.csv$/);
  const path = `${E2E.artifactsDir}/applications.csv`;
  await download.saveAs(path);
  const [header, ...rows] = readFileSync(path, 'utf8').replace(/^\uFEFF/, '').trim().split('\r\n');
  expect(header).toMatch(/^name,kind,criticality,category,supplier,description,owner_name,owner_email,/);
  expect(rows.length).toBeGreaterThan(0);
});
