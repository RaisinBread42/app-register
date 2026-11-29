import {expect, test, type Locator, type Page} from '@playwright/test';

/**
 * [47] AC6: a visual-regression baseline of the major states that do not move with the clock (spec §11 Regression):
 * sign-in, page not found, an empty filtered list, and the main dialogs. Pages built from the seeded data say "in 12 days" and "2 hours ago",
 * which change every day, so they are covered by axe and the screenshots at every width instead (docs/quality/accessibility.md).
 * Baselines live next to this file; after an intended change, update them with `bash scripts/e2e.sh visual-regression --update-snapshots`.
 */

const signedOut = {cookies: [], origins: []};
/** At most a few pixels of anti-aliasing: a missing close control, label or changed button text all fail it. */
const SAME_ENOUGH = {maxDiffPixels: 20, animations: 'disabled' as const};

async function dialogFrom(page: Page, path: string, button: string): Promise<Locator> {
  await page.goto(path);
  await page.getByRole('button', {name: button}).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

test('the sign-in page', async ({browser}) => {
  const context = await browser.newContext({storageState: signedOut});
  const page = await context.newPage();
  await page.goto('/sign-in');
  await expect(page.getByRole('button', {name: 'Sign in'})).toBeVisible();
  await expect(page).toHaveScreenshot('sign-in.png', SAME_ENOUGH);
  await context.close();
});

test('page not found', async ({page}) => {
  await page.goto('/no-such-page');
  await expect(page.getByRole('heading', {level: 1, name: 'Page not found'})).toBeVisible();
  await expect(page.getByRole('main')).toHaveScreenshot('not-found.png', SAME_ENOUGH);
});

test('the Add application dialog', async ({page}) => {
  const dialog = await dialogFrom(page, '/applications', '+ Add application');
  await expect(dialog).toHaveScreenshot('add-application.png', SAME_ENOUGH);
});

test('the Add a notice dialog', async ({page}) => {
  const dialog = await dialogFrom(page, '/notices', 'Add a notice');
  await expect(dialog).toHaveScreenshot('add-notice.png', SAME_ENOUGH);
});

test('the Applications list when no application matches', async ({page}) => {
  await page.goto('/applications?q=zzz-no-such-app');
  await expect(page.getByText('No applications match these filters')).toBeVisible();
  await expect(page.getByRole('table', {name: 'Applications'})).toHaveScreenshot('applications-no-match.png', SAME_ENOUGH);
});

test('the Add a relationship dialog', async ({page}) => {
  await page.goto('/applications');
  await page.getByRole('link', {name: 'Northwind Portal'}).first().click();
  await page.getByRole('tab', {name: 'Relationships'}).click();
  await page.getByRole('button', {name: 'Add relationship'}).click();
  const dialog = page.getByRole('dialog', {name: 'Add a relationship'});
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveScreenshot('add-relationship.png', SAME_ENOUGH);
});
