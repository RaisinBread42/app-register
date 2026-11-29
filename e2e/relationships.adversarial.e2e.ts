import {randomUUID} from 'node:crypto';
import {expect, test, type APIRequestContext} from '@playwright/test';
import {expectNoAxeViolations} from './helpers';

/**
 * ADV44 (adversarial) on the Relationships tab ([44] AC2-AC4): keyboard only, the add dialog under axe, an app link
 * in capitals, removal, and an archived app. Apps are made through the API with fresh names. Fictional data only.
 */

const API = {authorization: `Bearer ${process.env.APP_REGISTER_API_KEY}`};

async function post(request: APIRequestContext, path: string, data?: unknown) {
  const response = await request.post(path, {headers: {...API, 'idempotency-key': randomUUID()}, data});
  expect(response.status(), `${path} ${await response.text()}`).toBeLessThan(300);
  return response.json();
}

async function newApp(request: APIRequestContext, name: string): Promise<string> {
  const {people} = (await (await request.get('/api/people', {headers: API})).json()) as {people: {id: string; status: string}[]};
  const ownerId = people.find((person) => person.status === 'active')!.id;
  return ((await post(request, '/api/apps', {name, kind: 'in_house', criticality: 'low', ownerId})).app as {id: string}).id;
}

async function twoApps(request: APIRequestContext) {
  const suffix = randomUUID().slice(0, 6);
  const names = {from: `Adv44 Portal ${suffix}`, to: `Adv44 Ledger ${suffix}`};
  return {names, from: await newApp(request, names.from), to: await newApp(request, names.to)};
}

const relationshipsTab = (id: string) => `/applications/${id}?tab=relationships`;
// The API key records what a source says: it cannot claim a person entered it (D20).

test('ADV44-40: AC4 by keyboard alone: open the dialog, pick the application, describe it, save; it shows on both apps', async ({page, request}) => {
  const {names, from, to} = await twoApps(request);
  await page.goto(relationshipsTab(from));
  await page.getByRole('button', {name: 'Add relationship'}).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', {name: 'Add a relationship'});
  await expect(dialog).toBeVisible();
  await expectNoAxeViolations(page);
  const picker = dialog.getByRole('button', {name: /^Application/});
  await picker.focus();
  await page.keyboard.type(names.to);
  // Wait for the search to show the option, then commit it the way a keyboard user would (Arrow to it if Enter alone does not).
  await expect(page.getByRole('option', {name: names.to})).toBeVisible();
  await page.keyboard.press('Enter');
  if (!(await picker.textContent())?.includes(names.to)) {
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
  }
  await expect(picker).toContainText(names.to);
  await dialog.getByLabel('What for (optional)').focus();
  await page.keyboard.type('Ledger totals');
  await dialog.getByRole('button', {name: 'Add relationship'}).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('table', {name: 'What this application depends on'}).getByRole('row').filter({hasText: names.to})).toContainText('Ledger totals');
  await page.goto(relationshipsTab(to));
  await expect(page.getByRole('table', {name: 'Applications that depend on this one'}).getByRole('row').filter({hasText: names.from})).toBeVisible();
});

test('ADV44-41: a link to the app with its id in capitals (the page itself opens) shows the same relationships', async ({page, request}) => {
  const {names, from, to} = await twoApps(request);
  await post(request, `/api/apps/${from}/relationships`, {targetKind: 'app', targetAppId: to, verification: 'source', sourceName: 'Architecture review'});
  await page.goto(relationshipsTab(from.toUpperCase()));
  await expect(page.getByRole('heading', {name: names.from}).first()).toBeVisible();
  await expect(page.getByRole('table', {name: 'What this application depends on'}).getByRole('row').filter({hasText: names.to})).toBeVisible();
});

test('ADV44-42: Remove asks first (as Remove on the Dependencies tab does), so one keypress cannot drop a verified relationship', async ({page, request}) => {
  const {names, from, to} = await twoApps(request);
  await post(request, `/api/apps/${from}/relationships`, {targetKind: 'app', targetAppId: to, verification: 'source', sourceName: 'Architecture review'});
  await page.goto(relationshipsTab(from));
  const row = page.getByRole('table', {name: 'What this application depends on'}).getByRole('row').filter({hasText: names.to});
  await row.getByRole('button', {name: 'Remove'}).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alertdialog')).toBeVisible({timeout: 3000});
});

test('ADV44-43: AC3 an archived app still lists its relationships, read-only', async ({page, request}) => {
  const {names, from, to} = await twoApps(request);
  await post(request, `/api/apps/${from}/relationships`, {targetKind: 'app', targetAppId: to, verification: 'source', sourceName: 'Architecture review'});
  await post(request, `/api/apps/${from}/archive`);
  await page.goto(relationshipsTab(from));
  const dependsOn = page.getByRole('table', {name: 'What this application depends on'});
  await expect(dependsOn.getByRole('row').filter({hasText: names.to})).toContainText('Imported from Architecture review');
  await expect(page.getByRole('button', {name: 'Add relationship'})).toHaveCount(0);
  await expect(dependsOn.getByRole('button', {name: 'Remove'})).toHaveCount(0);
});
