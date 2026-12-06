/**
 * Adversarial e2e for [71] Application detail redesign. ADV71-E1 reads the run's seeded workspace and changes nothing;
 * ADV71-E2 makes its own workspace (e2e/fresh-workspace.ts). Fictional data only. Left uncommitted on purpose: a
 * failure is a finding.
 */
import {randomUUID} from 'node:crypto';
import {expect, test, type APIRequestContext, type Page} from '@playwright/test';
import {freshWorkspaceAdmin, signedInSession} from './fresh-workspace';
import {THEME} from './theme-colours';

const API = {authorization: `Bearer ${process.env.APP_REGISTER_API_KEY}`};
/** The theme's colours as the browser reports them, read from the built theme (theme-colours.ts). */
const ACCENT = THEME.accent;

async function seededAppId(request: APIRequestContext, name: string): Promise<string> {
  const {apps} = (await (await request.get('/api/apps', {headers: API})).json()) as {apps: {id: string; name: string}[]};
  return apps.find((app) => app.name === name)!.id;
}

/** Visible, button-sized things filled with the accent, traced to their control (the [71] AC3 test's method). */
const primaries = (page: Page) =>
  page.evaluate((accent) => {
    const main = document.querySelector('main, [role="main"]') ?? document.body;
    const filled = [...main.querySelectorAll('*')].filter((element) => element.getBoundingClientRect().height >= 20 && element.checkVisibility() && getComputedStyle(element).backgroundColor === accent);
    return [...new Set(filled.map((element) => element.closest('button, a')?.textContent?.trim() ?? element.tagName))];
  }, ACCENT);

test('ADV71-E1 AC3: Northwind Portal has one primary button on the page on its Hosting, Licences and Relationships tabs too', async ({page, request}) => {
  const id = await seededAppId(request, 'Northwind Portal');
  const shown: Record<string, string[]> = {};
  for (const tab of ['hosting', 'licence', 'relationships']) {
    await page.goto(`/applications/${id}?tab=${tab}`);
    await expect(page.getByRole('heading', {level: 2, name: 'Needs attention'})).toBeVisible();
    // [77] No Overview tab: the tab asked for is open, not the first one (Dependencies).
    await expect(page.getByRole('tab', {selected: true})).not.toHaveText(/^Dependencies/);
    shown[tab] = await primaries(page);
  }
  const counts = Object.fromEntries(Object.entries(shown).map(([tab, labels]) => [tab, labels.length]));
  expect(counts, `primary buttons per tab: ${JSON.stringify(shown)}`).toEqual({hosting: 1, licence: 1, relationships: 1});
});

test('ADV71-E2 an archived application\'s hero does not point to the Notices inbox, which does not list archived apps', async ({browser}) => {
  const {page, token} = await signedInSession(browser, await freshWorkspaceAdmin());
  const post = async (path: string, data?: unknown) => {
    const response = await page.request.post(path, {headers: {authorization: `Bearer ${token}`, 'idempotency-key': randomUUID()}, data});
    expect(response.ok(), `${path} ${await response.text()}`).toBe(true);
    return response.json();
  };
  const owner = await post('/api/people', {name: 'Robin Archive', email: `robin.${randomUUID().slice(0, 8)}@example.test`});
  const app = (await post('/api/apps', {name: 'Old Rota Planner', kind: 'saas', ownerId: owner.person.id})).app as {id: string};
  await post('/api/notices', {category: 'pricing', severity: 'low', title: 'Rota fee rises', summary: 'The supplier wrote that a fee changes.', appIds: [app.id]});
  await post(`/api/apps/${app.id}/archive`);

  await page.goto('/notices?status=all');
  await expect(page.getByRole('heading', {level: 1})).toBeVisible();
  await expect(page.getByText('Rota fee rises'), 'the inbox shows no notice of the archived app').toHaveCount(0);

  await page.goto(`/applications/${app.id}`);
  await expect(page.getByText('Archived', {exact: true})).toBeVisible();
  const hero = await page.getByRole('heading', {level: 2, name: 'Needs attention'}).locator('xpath=ancestor::*[.//*[normalize-space()="Critical 0"]][1]').innerText();
  expect(hero, 'the inbox hides archived apps, so do not point there (ADV-E13)').not.toContain('are in the Notices inbox');
  await page.context().close();
});
