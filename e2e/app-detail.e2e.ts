import {expect, test} from '@playwright/test';
import {expectNoAxeViolations} from './helpers';

const openPortal = async (page: import('@playwright/test').Page) => {
  await page.goto('/applications');
  await page.getByRole('link', {name: 'Northwind Portal'}).first().click();
  await expect(page.getByRole('heading', {level: 1, name: 'Northwind Portal'})).toBeVisible();
};

test('the detail page leads with health drivers: header facts, open notices, what lowers the score most, in-house fields', async ({page}) => {
  await openPortal(page);
  for (const label of ['Owner', 'Backup owner', 'Criticality', 'Environments']) {
    await expect(page.getByText(label, {exact: true}).first()).toBeVisible();
  }
  // [77] How fresh it is sits in the identity line ("… · checked 4 min ago"), where "Last checked" was.
  await expect(page.getByText(/ · checked /).first()).toBeVisible();
  await expect(page.getByRole('heading', {name: 'Open notices'})).toBeVisible();
  await expect(page.getByRole('link', {name: 'Review notice'}).first()).toBeVisible();
  await expect(page.getByText('Runs on', {exact: true})).toBeVisible();
  await expect(page.getByText('Azure App Service, UK South')).toBeVisible();

  // [77] "Contributing findings" (what lowers it) shows the top three deductions and how many more; "How the score works" shows every one.
  const score = page.getByRole('heading', {level: 2, name: 'Health score'}).locator('xpath=ancestor::*[contains(@class, "astryx-card")][1]');
  await expect(score.getByText(/^\d+ more deductions?$/)).toBeVisible();
  await expect(score.getByText(/^−\d+$/)).toHaveCount(4);
  await score.getByRole('button', {name: 'How the score works'}).click();
  expect(await score.getByText(/^−\d+ pts$/).count()).toBeGreaterThan(3);
  await expectNoAxeViolations(page);
});

test('Review notice opens the notice in the inbox; the Activity tab then shows what was done', async ({page}) => {
  await openPortal(page);
  await page.getByRole('link', {name: 'Review notice'}).first().click();
  // [77] On a wide screen the notice opens in a panel beside the Notices list, not in a modal drawer.
  const drawer = page.getByRole('region', {name: 'Selected notice'});
  await expect(drawer).toBeVisible();
  await drawer.getByRole('button', {name: 'Mark reviewing'}).click();
  await expect(drawer.getByText(/ · Reviewing · /)).toBeVisible();

  await openPortal(page);
  await page.getByRole('tab', {name: 'Activity'}).click();
  await expect(page).toHaveURL(/tab=activity/);
  await expect(page.getByText(/changed the status of “.+” on .+ \(now Reviewing\)/).first()).toBeVisible();
});
