import {randomUUID} from 'node:crypto';
import {expect, test, type APIRequestContext} from '@playwright/test';
import {expectNoAxeViolations} from './helpers';

/**
 * [46] Generated notice summaries: an Admin turns them on in Settings › Health scoring, and a long notice then shows its
 * first sentences, quoted and marked "Generated summary", above its full text. Its own app, archived at the end, and the
 * setting turned off again, so later suites see what they expect. Fictional data only.
 */

const API = {authorization: `Bearer ${process.env.APP_REGISTER_API_KEY}`};
const FIRST = 'From 1 March 2027 the Standard plan is priced per seat instead of per site.';
const LONG = `${FIRST} ${'Annual contracts keep their price until renewal, then move to the new list price. '.repeat(6)}`.trim();

async function post(request: APIRequestContext, path: string, data?: unknown) {
  const response = await request.post(path, {headers: {...API, 'idempotency-key': randomUUID()}, data});
  expect(response.status(), `${path} ${await response.text()}`).toBeLessThan(300);
  return response.json();
}

test('AC1/AC3: off by default; once an Admin turns it on, a long notice shows a quoted, labelled summary of its own text', async ({page, request}) => {
  const {people} = (await (await request.get('/api/people', {headers: API})).json()) as {people: {id: string}[]};
  const name = `Summary Demo ${randomUUID().slice(0, 6)}`;
  const appId = (await post(request, '/api/apps', {name, kind: 'saas', ownerId: people[0].id})).app.id as string;
  const title = `Per-seat pricing (${name})`;
  await post(request, '/api/notices', {category: 'pricing', severity: 'medium', title, summary: LONG, effectiveOn: '2027-03-01', appIds: [appId]});

  await page.goto('/notices');
  await page.getByRole('link', {name: title}).click();
  // [77] On a wide screen the notice opens in a panel beside the list.
  const drawer = page.getByRole('region', {name: 'Selected notice'});
  await expect(drawer.getByRole('heading', {level: 2, name: title})).toBeVisible();
  await expect(drawer.getByText(/Annual contracts keep their price/).first()).toBeVisible();
  await expect(drawer.getByText('Generated summary')).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.goto('/settings?section=scoring');
  const toggle = page.getByRole('switch', {name: 'Show generated summaries on long notices'});
  await expect(page.getByText(/Nothing is sent to an AI or any other service/)).toBeVisible();
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expectNoAxeViolations(page);

  await page.goto('/notices');
  await page.getByRole('link', {name: title}).click();
  await expect(drawer.getByRole('heading', {level: 2, name: title})).toBeVisible();
  await expect(drawer.getByText('Generated summary')).toBeVisible();
  await expect(drawer.getByText(`“${FIRST}`, {exact: false})).toBeVisible();
  await expectNoAxeViolations(page);

  await page.goto('/settings?section=scoring');
  await page.getByRole('switch', {name: 'Show generated summaries on long notices'}).click();
  await expect(page.getByRole('switch', {name: 'Show generated summaries on long notices'})).not.toBeChecked();
  await post(request, `/api/apps/${appId}/archive`);
});
