import {randomUUID} from 'node:crypto';
import {expect, test, type APIRequestContext} from '@playwright/test';

/**
 * ADV46 (adversarial) in the real drawer: what "Generated summary" shows a person for a supplier notice whose first
 * sentence names "the U.S.". Contract: docs/api.md "its first whole sentences ... A first sentence longer than that is
 * cut at a word and ends with '…'"; spec definition of done "without ... misleading confidence". Its own app, archived
 * at the end, and the setting turned off again whatever happens. Fictional data only.
 */

const API = {authorization: `Bearer ${process.env.APP_REGISTER_API_KEY}`};
const FIRST =
  'There is no change for accounts billed in the U.S. or the EU unless they renew after 1 March 2027, when the Standard plan moves to per-seat pricing and every seat costs 12 EUR a month instead of the flat site fee that is charged today for each office.';
const LONG = `${FIRST}${' Annual contracts keep their price until renewal, then move to the new list price.'.repeat(6)}`;
const FRAGMENT = '“There is no change for accounts billed in the U.S.”';

async function post(request: APIRequestContext, path: string, data?: unknown) {
  const response = await request.post(path, {headers: {...API, 'idempotency-key': randomUUID()}, data});
  expect(response.status(), `${path} ${await response.text()}`).toBeLessThan(300);
  return response.json();
}

test.afterEach(async ({request}) => {
  await request.patch('/api/settings/notice-summaries', {headers: API, data: {isEnabled: false}});
});

test('ADV46-17: the drawer never shows the bold "Generated summary" “There is no change for accounts billed in the U.S.” for a notice that announces a price change', async ({page, request}) => {
  const {people} = (await (await request.get('/api/people', {headers: API})).json()) as {people: {id: string}[]};
  const name = `Summary Probe ${randomUUID().slice(0, 6)}`;
  const appId = (await post(request, '/api/apps', {name, kind: 'saas', ownerId: people[0].id})).app.id as string;
  const title = `Per-seat pricing probe (${name})`;
  await post(request, '/api/notices', {category: 'pricing', severity: 'medium', title, summary: LONG, effectiveOn: '2027-03-01', appIds: [appId]});
  const patched = await request.patch('/api/settings/notice-summaries', {headers: API, data: {isEnabled: true}});
  expect(patched.status()).toBe(200);
  try {
    await page.goto('/notices');
    await page.getByRole('link', {name: title}).click();
    // [77] On a wide screen the notice opens in a panel beside the list.
    const drawer = page.getByRole('region', {name: 'Selected notice'});
    await expect(drawer.getByRole('heading', {level: 2, name: title})).toBeVisible();
    await expect(drawer.getByText('Generated summary')).toBeVisible();
    await expect(drawer.getByText(FRAGMENT, {exact: true})).toHaveCount(0);
  } finally {
    await post(request, `/api/apps/${appId}/archive`);
  }
});
