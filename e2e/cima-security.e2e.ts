import {randomUUID} from 'node:crypto';
import {expect, test, type Page} from '@playwright/test';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/**
 * [103] Governance › CIMA › Evidence & Findings › technical security evidence: an Admin sets up the thirteen evidence
 * tasks, imports outside results from CSV (a fail opens a finding, a pass evidences its area) and changes a policy
 * cadence. Whoever set a cadence is never offered its approval. Fictional names and tools only.
 */

const DAY_MS = 86_400_000;
const PEN_TEST = 'PT-2026-1 · Pen testers (fictional)';

/** Adds a corporate services entity and opens it. */
async function addEntity(page: Page): Promise<string> {
  const name = `Seven Mile Trust ${randomUUID().slice(0, 6)} Ltd`;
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
  return page.url();
}

const tabLink = (page: Page, name: string) => page.getByRole('navigation').filter({has: page.getByRole('link', {name: 'Controls', exact: true})}).getByRole('link', {name, exact: true});
/** A task's row, found by its area, which opens the task beside the list (a link-styled button). */
const taskRow = (page: Page, area: string) => page.getByRole('table', {name: 'Evidence tasks'}).getByRole('row').filter({has: page.getByRole('button', {name: area, exact: true})});

test('an Admin sets up the security evidence tasks, imports outside results and changes a policy cadence, which waits for someone else to approve it', async ({page}) => {
  const overview = await addEntity(page);
  const lastWeek = new Date(Date.now() - 7 * DAY_MS).toISOString().slice(0, 10);

  await page.goto(`${overview}/evidence`);
  await page.getByRole('link', {name: /^Technical security evidence/}).click();
  await expect(page).toHaveURL(/\/evidence\/security$/);
  await expect(tabLink(page, 'Evidence & Findings')).toHaveAttribute('aria-current', /.+/);
  await expect(page.getByRole('heading', {name: 'No evidence tasks yet', exact: true})).toBeVisible();
  await expectNoAxeViolations(page);

  // One task per area: nothing is evidenced yet, so every area needs something.
  await page.getByRole('button', {name: 'Set up evidence tasks'}).click();
  await expect(page.getByRole('heading', {level: 2, name: '13 of 13 areas need attention'})).toBeVisible();
  await expect(taskRow(page, 'Penetration tests').getByText('Every 12 months, R2 9.1(h)')).toBeVisible();
  await expect(taskRow(page, 'Patching').getByText('Every 12 months, policy not approved yet')).toBeVisible();

  // Outside results from a CSV file: checked first, then imported as checked.
  await page.getByRole('button', {name: 'Import results'}).click();
  const dialog = page.getByRole('dialog', {name: 'Import outside results'});
  const file = [
    'area,tool,reference,scope,performed_on,result,severity,remediation',
    `penetration_test,Pen testers (fictional),PT-2026-1,Internet-facing VPN gateway,${lastWeek},fail,high,Patch the VPN gateway firmware`,
    `vulnerability_assessment,Scanner (fictional),VA-2026-11,Client network,${lastWeek},pass,,`,
  ].join('\n');
  await dialog.locator('input[type=file]').setInputFiles({name: 'results.csv', mimeType: 'text/csv', buffer: Buffer.from(file)});
  await dialog.getByRole('button', {name: 'Check file'}).click();
  await expect(dialog.getByRole('table', {name: 'What each row of the file will do'}).getByRole('row').filter({hasText: 'PT-2026-1'}).getByText('Add the result')).toBeVisible();
  await expectNoAxeViolations(page);
  await dialog.getByRole('button', {name: 'Import 2 results'}).click();
  await expect(dialog).toBeHidden();
  const results = page.getByRole('table', {name: 'Outside results'});
  await expect(results.getByRole('row').filter({hasText: PEN_TEST}).getByText('Failed, High')).toBeVisible();
  await expect(results.getByRole('link', {name: 'Opened a finding'})).toBeVisible();
  await expect(taskRow(page, 'Penetration tests').getByText('Open finding')).toBeVisible();
  await expect(taskRow(page, 'Vulnerability assessments').getByText('Evidenced within its cadence')).toBeVisible();
  // Evidenced in time is not enough: no task has an accountable owner yet, so every area still needs attention.
  await expect(page.getByRole('heading', {level: 2, name: '13 of 13 areas need attention'})).toBeVisible();

  // A policy cadence: the Admin set it, so the Admin is never offered its approval.
  await taskRow(page, 'Patching').getByRole('button', {name: 'Patching', exact: true}).click();
  const drawer = page.getByRole('dialog', {name: 'Patching', exact: true});
  await expect(drawer.getByRole('button', {name: 'Approve cadence'})).toHaveCount(0);
  await drawer.getByRole('button', {name: 'Change task'}).click();
  const change = page.getByRole('dialog', {name: 'Change Patching'});
  await change.getByRole('spinbutton', {name: /^Cadence in months/}).fill('3');
  await change.getByRole('button', {name: 'Save'}).click();
  await expect(change).toBeHidden();
  await expect(drawer.getByText('Every 3 months, policy not approved yet')).toBeVisible();
  await expect(drawer.getByText('Policy cadence not approved')).toBeVisible();
  await expectNoAxeViolations(page);
  await page.keyboard.press('Escape');

  await page.setViewportSize({width: 360, height: 780});
  await page.goto(`${overview}/evidence/security`);
  await expectNoHorizontalScroll(page);
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'cima-security');

  // [115] The app follows the system's dark setting: the page passes axe in dark too.
  await page.emulateMedia({colorScheme: 'dark'});
  await page.goto(`${overview}/evidence/security`);
  await expectNoAxeViolations(page);
  await page.emulateMedia({colorScheme: 'light'});
});
