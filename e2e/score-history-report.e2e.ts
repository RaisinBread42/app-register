import {readFileSync} from 'node:fs';
import {expect, test} from '@playwright/test';
import {E2E} from './e2e-config';
import {captureAtAllWidths, expectNoAxeViolations} from './helpers';

/** [45] Score history on the application, with the reason for each change; the portfolio report as CSV. Fictional data only. */

test('AC1: the Activity tab shows the score history as a table, newest first, each row with why it changed', async ({page}) => {
  await page.goto('/applications');
  await page.getByRole('link', {name: 'Staff Directory'}).first().click();
  await page.getByRole('tab', {name: 'Activity'}).click();
  const history = page.getByRole('table', {name: 'Score history'});
  await expect(history.getByRole('columnheader', {name: 'Why it changed'})).toBeVisible();
  const rows = history.getByRole('row');
  // A header row and at least the baseline.
  expect(await rows.count()).toBeGreaterThan(1);
  await expect(rows.last()).toContainText(/First score recorded|:/);
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'app-score-history');
});

test('AC2: Governance › Portfolio CSV downloads every active application with its score, coverage, scoring version and open notices', async ({page}) => {
  await page.goto('/governance');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', {name: 'Portfolio CSV'}).click()]);
  expect(download.suggestedFilename()).toMatch(/^portfolio-\d{4}-\d{2}-\d{2}\.csv$/);
  const path = `${E2E.artifactsDir}/portfolio.csv`;
  await download.saveAs(path);
  const [header, ...rows] = readFileSync(path, 'utf8').replace(/^﻿/, '').trim().split('\r\n');
  expect(header).toBe('name,kind,criticality,score,status,coverage_checked,coverage_total,scoring_version,open_notices');
  expect(rows.some((row) => row.startsWith('Staff Directory,'))).toBe(true);
});

test('AC3: the Overview gets no charts', async ({page}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', {level: 1})).toBeVisible();
  await expect(page.locator('canvas')).toHaveCount(0);
  await expect(page.getByRole('img', {name: /chart/i})).toHaveCount(0);
});
