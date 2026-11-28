import {expect, test} from '@playwright/test';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/** [32] Settings › Health scoring: the version in use, the dry run against v2, and switching (then back to v1 for the other suites). */

test('the dry run lists every active application under v1 and v2 with coverage, and v1 stays in use until someone switches', async ({page}) => {
  await page.goto('/settings?section=scoring');
  await expect(page.getByRole('tab', {name: 'Health scoring', selected: true})).toBeVisible();
  const table = page.getByRole('table', {name: 'Health score under v1 and v2'});
  await expect(table.getByRole('row')).not.toHaveCount(1);
  await expect(table.getByRole('link', {name: 'Northwind Portal'})).toBeVisible();
  await expect(table.getByText(/\d+ of \d+ checked/).first()).toBeVisible();
  await expect(page.getByRole('button', {name: 'Save'})).toBeDisabled();
  await expect(page.getByText(/A stakeholder must approve v2/)).toBeVisible();
  await expectNoAxeViolations(page);
  await page.setViewportSize({width: 360, height: 780});
  await expectNoHorizontalScroll(page);
  await captureAtAllWidths(page, 'settings-scoring');
});

test('switching to v2 rescores the applications and shows coverage beside the score; switching back restores v1', async ({page}) => {
  await page.goto('/settings?section=scoring');
  const choose = async (label: RegExp) => {
    await page.getByRole('combobox', {name: 'Scoring'}).click();
    await page.getByRole('option', {name: label}).click();
    await page.getByRole('button', {name: 'Save'}).click();
    await expect(page.getByRole('button', {name: 'Save'})).toBeDisabled();
  };
  await choose(/^v2/);
  await page.goto('/applications');
  await page.getByRole('link', {name: 'Northwind Portal'}).first().click();
  await expect(page.getByText(/Coverage: \d+ of \d+ monitorable/)).toBeVisible();
  await expect(page.getByText(/· Base \d+/).first()).toBeAttached();

  await page.goto('/settings?section=scoring');
  await choose(/^v1/);
  await expect(page.getByRole('combobox', {name: 'Scoring'})).toContainText('v1');
});
