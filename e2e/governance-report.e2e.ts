import {readFileSync} from 'node:fs';
import {expect, test} from '@playwright/test';
import {E2E} from './e2e-config';
import {expectNoAxeViolations} from './helpers';

/** [51] "Export PDF" on the Governance Board downloads the board-ready PDF for the chosen period. */

const REPORT = `${E2E.artifactsDir}/governance-report.pdf`;

test('Export PDF on the board downloads a PDF for the chosen period, kept with the e2e artifacts for review', async ({page}) => {
  await page.goto('/governance');
  await page.getByRole('combobox', {name: 'Report period'}).click();
  await page.getByRole('option', {name: 'Last 7 days'}).click();
  await expectNoAxeViolations(page);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', {name: 'Export PDF'}).click()]);
  expect(download.suggestedFilename()).toMatch(/^governance-report-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.pdf$/);
  await download.saveAs(REPORT);
  const bytes = readFileSync(REPORT);
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  expect(bytes.length).toBeGreaterThan(5_000);
});

test('the report needs a session, like the board: without one it asks to sign in', async ({browser}) => {
  const context = await browser.newContext({storageState: {cookies: [], origins: []}});
  const page = await context.newPage();
  await page.goto('/governance/report?period=30d');
  await expect(page).toHaveURL(/\/sign-in\?next=/);
  await context.close();
});
