import {randomUUID} from 'node:crypto';
import {expect, test, type APIRequestContext} from '@playwright/test';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/** [50] Governance › History: what changed across the portfolio, filtered in the URL, every row a link. */

const API = {authorization: `Bearer ${process.env.APP_REGISTER_API_KEY}`};

async function post(request: APIRequestContext, path: string, data?: unknown) {
  const response = await request.post(path, {headers: {...API, 'idempotency-key': randomUUID()}, data});
  expect(response.status(), `${path} ${await response.text()}`).toBeLessThan(300);
  return response.json();
}

/** An app of its own, with a change of owner today, so the test never depends on other suites' data. */
async function appWithOwnerChange(request: APIRequestContext): Promise<{id: string; name: string}> {
  const {people} = (await (await request.get('/api/people', {headers: API})).json()) as {people: {id: string}[]};
  const name = `History ${randomUUID().slice(0, 6)}`;
  const {app} = await post(request, '/api/apps', {name, kind: 'saas', ownerId: people[0].id});
  const patched = await request.patch(`/api/apps/${app.id}`, {headers: {...API, 'idempotency-key': randomUUID()}, data: {ownerId: people[1].id}});
  expect(patched.status()).toBe(200);
  return {id: app.id, name};
}

test('History opens from the board with the period summary; filtering by app keeps the filter in the URL, and a row opens what it is about', async ({page, request}) => {
  const app = await appWithOwnerChange(request);
  await page.goto('/governance');
  await page.getByRole('link', {name: 'History: what changed, and who did it'}).click();
  await expect(page.getByRole('heading', {level: 1, name: 'History'})).toBeVisible();
  await expect(page.getByText(/to .*: (Handled \d+ notices?|Nothing handled); \d+ new critical/)).toBeVisible();

  await page.getByRole('combobox', {name: 'Application'}).click();
  await page.getByRole('option', {name: app.name}).click();
  await expect(page).toHaveURL(new RegExp(`/governance/history\\?app=${app.id}`));
  const row = page.getByRole('link', {name: new RegExp(`changed the owner of ${app.name}`)});
  await expect(row).toBeVisible();
  await expect(page.getByText(/^Ownership changed · by /)).toBeVisible();

  await page.reload();
  await expect(row).toBeVisible();
  await row.click();
  await expect(page).toHaveURL(new RegExp(`/applications/${app.id}\\?tab=activity`));
  await expect(page.getByText(new RegExp(`changed the owner of ${app.name}`))).toBeVisible();
  await post(request, `/api/apps/${app.id}/archive`);
});

test('a custom range the API refuses says why instead of showing an empty history', async ({page}) => {
  await page.goto('/governance/history?period=custom&from=2026-11-28&to=2026-11-01');
  await expect(page.getByText('That period cannot be shown')).toBeVisible();
  await expect(page.getByText(/on or before/)).toBeVisible();
});

test('at 360, 768 and 1280 px History fits without sideways scroll, passes axe, and its filters work by keyboard', async ({page}) => {
  await page.setViewportSize({width: 360, height: 780});
  await page.goto('/governance/history');
  await expect(page.getByRole('heading', {level: 1, name: 'History'})).toBeVisible();
  await expectNoHorizontalScroll(page);
  await expectNoAxeViolations(page);

  await page.getByRole('combobox', {name: 'Change'}).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/change=/);
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'governance-history');
});
