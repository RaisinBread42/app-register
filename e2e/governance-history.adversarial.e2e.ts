import {randomUUID} from 'node:crypto';
import {expect, test, type APIRequestContext} from '@playwright/test';
import {expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/** [50] Adversarial review of Governance › History in the browser, kept as regression tests: 360 px with a custom range and long rows, keyboard paging. */

const API = {authorization: `Bearer ${process.env.APP_REGISTER_API_KEY}`};

async function post(request: APIRequestContext, path: string, data?: unknown) {
  const response = await request.post(path, {headers: {...API, 'idempotency-key': randomUUID()}, data});
  expect(response.status(), `${path} ${await response.text()}`).toBeLessThan(300);
  return response.json();
}

test('AC7: at 360 px a custom range (with its date inputs) fits without sideways scroll and passes axe', async ({page}) => {
  await page.setViewportSize({width: 360, height: 780});
  await page.goto('/governance/history?period=custom&from=2026-10-01&to=2026-11-28');
  await expect(page.getByRole('heading', {level: 1, name: 'History'})).toBeVisible();
  await expectNoHorizontalScroll(page);
  await expectNoAxeViolations(page);
});

test('AC7: at 360 px a row with a long unbroken notice title still fits without sideways scroll', async ({page, request}) => {
  const {people} = (await (await request.get('/api/people', {headers: API})).json()) as {people: {id: string}[]};
  const {app} = await post(request, '/api/apps', {name: `Long ${randomUUID().slice(0, 6)}`, kind: 'saas', ownerId: people[0].id});
  const title = `Price-list-${'x'.repeat(120)}`;
  await post(request, '/api/notices', {category: 'pricing', severity: 'high', title, summary: 'A long title.', effectiveOn: '2027-01-01', appIds: [app.id]});

  await page.setViewportSize({width: 360, height: 780});
  await page.goto(`/governance/history?app=${app.id}`);
  await expect(page.getByRole('link', {name: new RegExp(`entered “${title}”`)})).toBeVisible();
  await expectNoHorizontalScroll(page);
  await post(request, `/api/apps/${app.id}/archive`);
});

test('AC7: the Change filter can be chosen with the keyboard alone (focus, Enter, arrows, Enter)', async ({page}) => {
  await page.goto('/governance/history');
  const change = page.getByRole('combobox', {name: 'Change'});
  await change.focus();
  await page.keyboard.press('Enter');
  for (let step = 0; step < 9; step++) {
    await page.keyboard.press('ArrowDown');
  }
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/change=owner/);
  await expect(change).toHaveText(/Ownership changed/);
});

test('AC2: the History link on the board is found by its exact name even when an app called "History …" is listed there', async ({page, request}) => {
  const {people} = (await (await request.get('/api/people', {headers: API})).json()) as {people: {id: string}[]};
  const {app} = await post(request, '/api/apps', {name: `History ${randomUUID().slice(0, 6)}`, kind: 'saas', ownerId: people[0].id});
  await page.goto('/governance');
  // The board's History link has a name no application can take over (the e2e first used /^History/, which matched both).
  await expect(page.getByRole('link', {name: 'History: what changed, and who did it'})).toHaveCount(1);
  await post(request, `/api/apps/${app.id}/archive`);
});

test('control: the board → History → app filter → row → Activity flow works with an exact link name', async ({page, request}) => {
  const {people} = (await (await request.get('/api/people', {headers: API})).json()) as {people: {id: string}[]};
  const name = `Flow ${randomUUID().slice(0, 6)}`;
  const {app} = await post(request, '/api/apps', {name, kind: 'saas', ownerId: people[0].id});
  const patched = await request.patch(`/api/apps/${app.id}`, {headers: {...API, 'idempotency-key': randomUUID()}, data: {ownerId: people[1].id}});
  expect(patched.status()).toBe(200);
  await page.goto('/governance');
  await page.getByRole('link', {name: /^History: what changed/}).click();
  await page.getByRole('combobox', {name: 'Application'}).click();
  await page.getByRole('option', {name}).click();
  await expect(page).toHaveURL(new RegExp(`/governance/history\\?app=${app.id}`));
  const row = page.getByRole('link', {name: new RegExp(`changed the owner of ${name}`)});
  await row.click();
  await expect(page).toHaveURL(new RegExp(`/applications/${app.id}\\?tab=activity`));
  await expect(page.getByText(new RegExp(`changed the owner of ${name}`))).toBeVisible();
  await post(request, `/api/apps/${app.id}/archive`);
});

test('AC6/AC7: "Older changes" is reachable by keyboard and opens the next page', async ({page, request}) => {
  // An app of its own with more than one page (50) of changes: its owner handed back and forth 26 times.
  const {people} = (await (await request.get('/api/people', {headers: API})).json()) as {people: {id: string}[]};
  const {app} = await post(request, '/api/apps', {name: `Paging ${randomUUID().slice(0, 6)}`, kind: 'saas', ownerId: people[0].id});
  for (let turn = 0; turn < 26; turn++) {
    for (const person of [people[1], people[0]]) {
      const response = await request.patch(`/api/apps/${app.id}`, {headers: {...API, 'idempotency-key': randomUUID()}, data: {ownerId: person.id}});
      expect(response.status()).toBe(200);
    }
  }
  await page.goto(`/governance/history?app=${app.id}&change=owner`);
  const older = page.getByRole('link', {name: 'Older changes'});
  await older.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/before=/);
  await expect(page.getByRole('link', {name: 'Back to the newest'})).toBeVisible();
  await expect(page.getByRole('link', {name: /changed the owner of Paging/})).toHaveCount(2);
  await post(request, `/api/apps/${app.id}/archive`);
});
