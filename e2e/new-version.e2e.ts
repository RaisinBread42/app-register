import {expect, test, type Page} from '@playwright/test';
import {expectNoAxeViolations} from './helpers';

/**
 * [149] When a new version is deployed, an open page asks to be reloaded. The deploy is played by answering the version
 * check with another build id; nothing else on the page is changed.
 */

const VERSION_ROUTE = '**/api/health/version';
const TITLE = 'A new version of App Register is ready';

/** Shows the page again, as switching back to its tab does: the page asks which version the server runs. */
async function comeBack(page: Page) {
  const asked = page.waitForResponse((response) => response.url().endsWith('/api/health/version'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await asked;
}

test('[149] an open page asks to reload once a new version runs; the dialog cannot be dismissed, and Reload now loads the new version', async ({page}) => {
  await page.goto('/applications');
  await expect(page.getByRole('heading', {level: 1, name: 'Applications'})).toBeVisible();

  // AC4: the same version: nothing is shown, and the prompt's text is not in the page at all (hidden text would be found
  // by every search of the page's text).
  await comeBack(page);
  await expect(page.getByRole('alertdialog', {name: TITLE})).toHaveCount(0);
  await expect(page.getByText(/Reload the page to use it/)).toHaveCount(0);

  // AC2: the server now runs another build.
  await page.route(VERSION_ROUTE, (route) => route.fulfill({json: {version: 'a-newer-build'}}));
  await comeBack(page);
  const dialog = page.getByRole('alertdialog', {name: TITLE});
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Anything not saved on this page will be lost');
  await expectNoAxeViolations(page);

  // AC3: Escape and a click outside leave it open; Reload now is the only way on.
  await page.keyboard.press('Escape');
  await page.mouse.click(5, 5);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button')).toHaveText(['Reload now']);

  await page.unroute(VERSION_ROUTE);
  await Promise.all([page.waitForEvent('load'), dialog.getByRole('button', {name: 'Reload now'}).click()]);
  await expect(page.getByRole('heading', {level: 1, name: 'Applications'})).toBeVisible();
  await comeBack(page);
  await expect(page.getByRole('alertdialog', {name: TITLE})).toHaveCount(0);
});

test('[149] an answer that is not a version (an error) is ignored, never shown', async ({page}) => {
  await page.goto('/applications');
  await expect(page.getByRole('heading', {level: 1, name: 'Applications'})).toBeVisible();
  await page.route(VERSION_ROUTE, (route) => route.fulfill({status: 502, body: 'Bad gateway'}));
  await comeBack(page);
  await expect(page.getByRole('alertdialog', {name: TITLE})).toHaveCount(0);
  await expect(page.getByText('This page could not load')).toHaveCount(0);
});
