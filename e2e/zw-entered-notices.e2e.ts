import {randomUUID} from 'node:crypto';
import {expect, test, type APIRequestContext} from '@playwright/test';
import {captureAtAllWidths, expectNoAxeViolations} from './helpers';

/**
 * [36] A licensing or pricing notice entered by a person: added from Notices for an app,
 * shown in the inbox labelled as entered by a person, counted on the app's pricing health
 * until it is marked handled. Its own app, archived at the end, so later suites keep their counts.
 */

const API = {authorization: `Bearer ${process.env.APP_REGISTER_API_KEY}`};

async function post(request: APIRequestContext, path: string, data?: unknown) {
  const response = await request.post(path, {headers: {...API, 'idempotency-key': randomUUID()}, data});
  expect(response.status(), `${path} ${await response.text()}`).toBeLessThan(300);
  return response.json();
}

test('a pricing notice added by hand is in Notices as entered by a person, lowers the app’s pricing health, and stops counting once handled', async ({page, request}) => {
  const {people} = (await (await request.get('/api/people', {headers: API})).json()) as {people: {id: string}[]};
  const name = `Pricing Demo ${randomUUID().slice(0, 6)}`;
  const appId = (await post(request, '/api/apps', {name, kind: 'saas', ownerId: people[0].id})).app.id as string;
  const title = `Per-seat price rises 8% (${name})`;

  await page.goto('/notices');
  await page.getByRole('button', {name: 'Add a notice'}).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Coverage is manual')).toBeVisible();
  await dialog.getByRole('button', {name: /^Applications it affects/}).click();
  await page.getByRole('option', {name}).click();
  await page.keyboard.press('Escape');
  await dialog.getByRole('textbox', {name: /^Title/}).fill(title);
  await dialog.getByRole('textbox', {name: /^What changed/}).fill('The supplier wrote that the per-seat price goes from £10 to £10.80 at renewal.');
  await dialog.getByRole('combobox', {name: /^Severity/}).click();
  await page.getByRole('option', {name: 'High', exact: true}).click();
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'notices-add-entered');
  await dialog.getByRole('button', {name: 'Add notice'}).click();
  await expect(dialog).toBeHidden();

  await page.getByRole('link', {name: title}).click();
  // [77] On a wide screen the notice opens in a panel beside the list.
  const drawer = page.getByRole('region', {name: 'Selected notice'});
  await expect(drawer.getByRole('heading', {level: 2, name: title})).toBeVisible();
  await expect(drawer.getByText(/Entered by a person · Entered /)).toBeVisible();
  await expect(drawer.getByText(/counts towards .* pricing health/)).toBeVisible();
  await expectNoAxeViolations(page);

  await page.goto(`/applications/${appId}`);
  await expect(page.getByText('Per-seat price rises 8%').first()).toBeVisible();

  await page.goto('/notices');
  await page.getByRole('link', {name: title}).click();
  await expect(drawer.getByRole('heading', {level: 2, name: title})).toBeVisible();
  await drawer.getByRole('button', {name: 'Mark handled'}).click();
  await drawer.getByRole('textbox', {name: 'Evidence'}).fill('Budget for 2027 raised; approved by finance');
  await drawer.getByRole('button', {name: 'Mark handled'}).click();
  await expect(page.getByRole('region', {name: 'Notifications'}).getByText(/^Marked handled:/)).toBeVisible({timeout: 5000});

  const {app} = (await (await request.get(`/api/apps/${appId}`, {headers: API})).json()) as {app: {health: {dimensions: {pricing: unknown}}}};
  expect(app.health.dimensions.pricing).toBeNull();
  await post(request, `/api/apps/${appId}/archive`);
});
