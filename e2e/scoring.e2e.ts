import {expect, test, type APIRequestContext} from '@playwright/test';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/** [32] Settings › Health scoring: the version in use, the impact preview (dry run) against v2, and switching from the save under it (then back to v1 for the other suites). */

const API = {authorization: `Bearer ${process.env.APP_REGISTER_API_KEY}`};
const versionNow = async (request: APIRequestContext) => ((await (await request.get('/api/settings/scoring', {headers: API})).json()) as {version: string}).version;

// Whatever happens in a test, the suites after this one score with v1.
test.afterEach(async ({request}) => {
  await request.patch('/api/settings/scoring', {headers: API, data: {version: 'v1'}});
});

test('the dry run lists every active application under v1 and v2 with coverage, and v1 stays in use until someone switches', async ({page}) => {
  await page.goto('/settings?section=scoring');
  await expect(page.getByRole('navigation').first().getByRole('link', {name: 'Health scoring', exact: true})).toHaveAttribute('aria-current', 'page');
  const table = page.getByRole('table', {name: 'Health score under v1 and v2'});
  await expect(table.getByRole('row')).not.toHaveCount(1);
  await expect(table.getByRole('link', {name: 'Northwind Portal'})).toBeVisible();
  await expect(table.getByText(/\d+ of \d+ checked/).first()).toBeVisible();
  await expect(page.getByRole('button', {name: 'Save scoring version'})).toBeDisabled();
  await expect(page.getByText(/A stakeholder must approve v2/)).toBeVisible();
  await expectNoAxeViolations(page);
  await page.setViewportSize({width: 360, height: 780});
  await expectNoHorizontalScroll(page);
  // The card clips what runs past it, so the page doesn't scroll: check the selector itself fits on a phone.
  const selectorBox = await page.getByRole('combobox', {name: 'Scoring'}).boundingBox();
  expect((selectorBox?.x ?? 0) + (selectorBox?.width ?? 0), 'the Scoring selector ends inside a 360px screen').toBeLessThanOrEqual(360);
  await captureAtAllWidths(page, 'settings-scoring');
});

test('switching to v2 needs who approved it, rescores the applications and shows coverage beside the score; switching back restores v1', async ({page, request}) => {
  await page.goto('/settings?section=scoring');
  const choose = async (label: RegExp, version: string, note?: string) => {
    // The dry-run table below can still be settling when the list opens; each try starts with the list closed.
    await expect(async () => {
      await page.keyboard.press('Escape');
      await page.getByRole('combobox', {name: 'Scoring'}).click();
      await page.getByRole('option', {name: label}).click({timeout: 2000});
    }).toPass({timeout: 15_000});
    if (note) {
      await expect(page.getByRole('button', {name: 'Save scoring version'})).toBeDisabled();
      await page.getByRole('textbox', {name: /Who approved v2/}).fill(note);
    }
    await page.getByRole('button', {name: 'Save scoring version'}).click();
    await expect.poll(() => versionNow(request)).toBe(version);
  };
  await choose(/^v2/, 'v2', 'Approved by the IT director on 2 Dec 2026');
  await page.goto('/applications');
  await expect(page.getByText(/\d+ of \d+ checked/).first()).toBeVisible();
  await page.getByRole('link', {name: 'Northwind Portal'}).first().click();
  await expect(page.getByText(/Coverage: \d+ of \d+ monitorable/)).toBeVisible();
  // [77] Each deduction's detail is in the full breakdown, under "How the score works".
  await page.getByRole('button', {name: 'How the score works'}).click();
  await expect(page.getByText(/· Base \d+/).first()).toBeAttached();

  await page.goto('/settings?section=scoring');
  await choose(/^v1/, 'v1');
});
