import {expect, test} from '@playwright/test';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/** [49] The Governance Board: summary first, figures that drill down to the existing lists, every width. */

test('the board opens from the nav with how fresh its data is, what needs a decision first, then the executive summary and every section', async ({page}) => {
  await page.goto('/');
  await page.getByRole('navigation').first().getByRole('link', {name: /^Governance$/}).click();
  await expect(page.getByRole('heading', {level: 1, name: 'Governance'})).toBeVisible();
  // [78] The freshness line of the redesigned screens replaces "As of …": when a source last answered, or why none has.
  await expect(page.getByRole('heading', {level: 1}).locator('xpath=..').getByText(/^(Checked .+ ago|Could not read the sources|No source|.*not checked yet)/).first()).toBeVisible();
  const headings = await page.getByRole('heading', {level: 2}).allInnerTexts();
  expect(headings[0]).toMatch(/^\d+\s+needs? a decision$|^Nothing needs a decision$/);
  expect(headings.slice(1, 7)).toEqual(['Executive summary', 'Portfolio health', 'Outstanding risk', 'Owners', 'Coming up', 'Reports and exports']);
  await expect(page.getByText(/notices? (is|are) open|No notices are open/)).toBeVisible();
  await expectNoAxeViolations(page);
});

test('a figure drills down to the filtered list in one click (open security notices → the Notices list filtered by kind)', async ({page}) => {
  await page.goto('/governance');
  const security = page.getByRole('row').filter({hasText: 'Security advisory'});
  const open = security.getByRole('link').first();
  const count = Number(await open.innerText());
  await open.click();
  await expect(page).toHaveURL(/\/notices\?category=security/);
  await expect(page.locator('a[data-inbox-row]')).toHaveCount(count);
});

test('a severity figure and an owner drill down to the filtered lists', async ({page}) => {
  await page.goto('/governance');
  const severities = page.getByRole('heading', {name: 'Open notices by severity'}).locator('xpath=..');
  const critical = severities.getByRole('link', {name: /^\d+ open notices: Critical$/});
  const count = Number(await critical.innerText());
  await critical.click();
  await expect(page).toHaveURL(/\/notices\?severity=critical/);
  await expect(page.locator('a[data-inbox-row]')).toHaveCount(count);

  await page.goto('/governance');
  const owners = page.getByRole('heading', {name: /^Open notices by owner/}).locator('xpath=..');
  const owner = owners.getByRole('link').first();
  const name = await owner.innerText();
  await owner.click();
  await expect(page).toHaveURL(/\/applications\?owner=/);
  // [69] The first application row (the list's group headers hold no links).
  await expect(page.getByRole('row').filter({has: page.getByRole('link')}).first()).toContainText(name);
});

test('a portfolio figure drills down to the filtered applications list', async ({page}) => {
  await page.goto('/governance');
  await page.getByText('Insufficient data', {exact: true}).locator('xpath=..').getByRole('link').click();
  await expect(page).toHaveURL(/\/applications\?health=not_monitored/);
  await expect(page.getByRole('heading', {level: 1, name: 'Applications'})).toBeVisible();
});

test('at 360, 768 and 1280 px the board fits without sideways scroll and passes axe', async ({page}) => {
  await page.setViewportSize({width: 360, height: 780});
  await page.goto('/governance');
  await expect(page.getByRole('heading', {level: 1, name: 'Governance'})).toBeVisible();
  await expectNoHorizontalScroll(page);
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'governance');
});
