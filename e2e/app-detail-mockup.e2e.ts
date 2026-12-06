import {randomUUID} from 'node:crypto';
import {expect, test, type APIRequestContext, type Page} from '@playwright/test';
import {VIEWPORTS} from './e2e-config';
import {freshWorkspaceAdmin, signedInSession} from './fresh-workspace';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/**
 * [77] The application page matches its approved mockup: identity with Edit details and a "···" menu, the hero (count,
 * what to fix first, severity pills, coverage) beside the open notices with Copy fix instructions (#119), Business context and
 * the Health score side by side, then the tabs in a card with no Overview tab. Seeded demo workspace, read only, except where
 * a test makes its own app or workspace. Fictional data only.
 */

const API = {authorization: `Bearer ${process.env.APP_REGISTER_API_KEY}`};

async function appId(request: APIRequestContext, name: string): Promise<string> {
  const {apps} = (await (await request.get('/api/apps', {headers: API})).json()) as {apps: {id: string; name: string}[]};
  return apps.find((app) => app.name === name)!.id;
}

async function openPortal(page: Page, request: APIRequestContext, query = '') {
  await page.setViewportSize({width: 1280, height: 900});
  await page.goto(`/applications/${await appId(request, 'Northwind Portal')}${query}`);
  await expect(page.getByRole('heading', {level: 1, name: 'Northwind Portal'})).toBeVisible();
}

const hero = (page: Page) => page.getByRole('heading', {level: 2, name: /^Open notices/}).locator('xpath=ancestor::*[contains(@class, "astryx-card")][1]');
const card = (page: Page, title: string) => page.getByRole('heading', {level: 2, name: title}).locator('xpath=ancestor::*[contains(@class, "astryx-card")][1]');
const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

test('identity: the name, "In-house · category · owner · checked …", Edit details and a "More actions" menu; the breadcrumb replaces the back link', async ({page, request}) => {
  await openPortal(page, request);
  await expect(page.getByText(/^In-house · Customer portal · owner .+ · checked /)).toBeVisible();
  await expect(page.getByRole('link', {name: 'Edit details'})).toHaveAttribute('href', /\/applications\/.+\/edit$/);
  await expect(page.getByRole('button', {name: 'More actions'})).toBeVisible();
  await expect(page.getByRole('link', {name: 'All applications'})).toHaveCount(0);
  await expect(page.getByRole('navigation', {name: 'Breadcrumb'}).getByRole('link', {name: 'Applications'})).toBeVisible();
  await expect(page.getByRole('link', {name: 'Edit application'})).toHaveCount(0);
});

test('the hero: the count of open notices, what to fix first and its next step, the severity pills and how much is checked', async ({page, request}) => {
  await openPortal(page, request);
  const panel = hero(page);
  await expect(panel.getByText(/^\d+ critical of \d+ open notices?$/)).toBeVisible();
  await expect(panel.getByText('Fix express first', {exact: true})).toBeVisible();
  await expect(panel.getByText(/^Upgrade express on Northwind Portal/)).toBeVisible();
  for (const severity of ['Critical', 'High', 'Medium', 'Low and info']) {
    await expect(panel.getByText(new RegExp(`^${severity} \\d+$`))).toBeVisible();
  }
  await expect(panel.getByText(/^\d+ of \d+ items? checked · checked/)).toBeVisible();
  await expect(panel.getByRole('heading', {level: 2, name: /^Open notices \d+$/})).toBeVisible();
  await expect(panel.getByText(/ · OSV · found /).first()).toBeVisible();
  await expect(panel.getByRole('button', {name: /^Copy fix instructions for .*request smuggling/})).toBeVisible();
  // The outage is not fixed by a code change, so it has no copy option.
  await expect(panel.getByRole('button', {name: /^Copy fix instructions for Demo: degraded/})).toHaveCount(0);
  await expect(panel.getByRole('link', {name: 'Review notice'}).first()).toHaveAttribute('data-variant', 'primary');
});

test('#119 "Copy fix instructions for all" copies every fixable open notice, grouped by package, with what needs a person', async ({page, request}) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await openPortal(page, request);
  await hero(page).getByRole('button', {name: 'Copy fix instructions for all'}).click();
  await expect(page.getByRole('region', {name: 'Notifications'}).getByText('Fix instructions copied')).toBeVisible();
  const markdown = await clipboard(page);
  expect(markdown).toContain('# Fix open notices in Northwind Portal');
  expect(markdown).toContain('## express');
  expect(markdown).toContain('## Not included, needs a person');
  expect(markdown).toContain('> Demo: degraded performance');
});

test('#119 when the browser refuses the clipboard, a dialog shows the Markdown to copy by hand', async ({page, request}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', {value: () => Promise.reject(new DOMException('Refused', 'NotAllowedError'))});
    document.execCommand = () => false;
  });
  await openPortal(page, request);
  await hero(page).getByRole('button', {name: /^Copy fix instructions for .*request smuggling/}).click();
  const dialog = page.getByRole('dialog', {name: 'Copy the fix instructions'});
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('textbox', {name: 'Fix instructions'})).toHaveValue(/## express/);
  await expectNoAxeViolations(page);
});

test('Business context and the Health score sit side by side below the hero, above the tabs', async ({page, request}) => {
  await openPortal(page, request);
  const about = card(page, 'Business context');
  for (const label of ['Owner', 'Backup owner', 'Criticality', 'Environments', 'Runs on', 'Code', 'If it stops', 'Data it holds', 'Contract']) {
    await expect(about.getByText(label, {exact: true})).toBeVisible();
  }
  await expect(about.getByText('Production, staging', {exact: true})).toBeVisible();
  await expect(about.getByText('Azure App Service, UK South', {exact: true})).toBeVisible();
  await expect(about.getByText('None: built in-house', {exact: true})).toBeVisible();
  const [heroBox, aboutBox, scoreBox, tabsBox] = await Promise.all([hero(page).boundingBox(), about.boundingBox(), card(page, 'Health score').boundingBox(), page.getByRole('tablist').boundingBox()]);
  expect(aboutBox!.y, 'below the hero').toBeGreaterThan(heroBox!.y + heroBox!.height);
  expect(Math.abs(scoreBox!.y - aboutBox!.y), 'side by side').toBeLessThan(2);
  expect(scoreBox!.x, 'the score on the right').toBeGreaterThan(aboutBox!.x + aboutBox!.width);
  expect(tabsBox!.y, 'the tabs come last').toBeGreaterThan(aboutBox!.y + aboutBox!.height);
});

test('the Health score: "/ 100" with its word and coverage, what lowers it, and "How the score works" opens every deduction', async ({page, request}) => {
  await openPortal(page, request);
  const score = card(page, 'Health score');
  await expect(score).toContainText('/ 100');
  await expect(score.getByText(/^Coverage: \d+ of \d+ monitorable/)).toBeVisible();
  await expect(score.getByText('Contributing findings', {exact: true})).toBeVisible();
  await expect(score.getByText(/^−\d+$/).first()).toBeVisible();
  const toggle = score.getByRole('button', {name: 'How the score works'});
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(score.getByText('Starting score')).toHaveCount(0);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(score.getByText('Starting score')).toBeVisible();
  await expect(score.getByText('Current health score')).toBeVisible();
  await expect(score.getByText(/^Based on /)).toBeVisible();
  expect(await score.getByText(/^−\d+ pts$/).count()).toBeGreaterThanOrEqual(await score.getByText(/^−\d+$/).count());
});

test('the tabs: Dependencies (with its at-risk count) opens first, no Overview tab, and ?tab=overview falls back to Dependencies', async ({page, request}) => {
  await openPortal(page, request);
  const names = await page.getByRole('tab').allInnerTexts();
  expect(names.map((name) => name.replace(/\s+/g, ' ').trim())).toEqual(['Dependencies · 1 at risk', 'Hosting · 1', 'Licences', expect.stringMatching(/^Relationships( · \d+)?$/), expect.stringMatching(/^People with access( · \d+)?$/), 'Deploys', 'Activity']);
  await expect(page.getByRole('tab', {name: /^Dependencies/, selected: true})).toBeVisible();
  await openPortal(page, request, '?tab=overview');
  await expect(page.getByRole('tab', {name: /^Dependencies/, selected: true})).toBeVisible();
});

test('the Dependencies tab: packages, source and freshness; riskiest first; each package at risk copies its own fix instructions', async ({page, request}) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await openPortal(page, request);
  const panel = page.getByRole('tabpanel');
  await expect(panel.getByText(/^\d+ packages? · (checked .+|not checked yet)$/)).toBeVisible();
  const table = panel.getByRole('table', {name: 'Packages'});
  for (const header of ['Package', 'In use', 'Latest', 'Status']) {
    await expect(table.getByRole('columnheader', {name: header})).toBeVisible();
  }
  await expect(table.getByRole('row').nth(1)).toContainText('express');
  await expect(table.getByRole('link', {name: /^Critical advisory DEMO-2026-0001/})).toBeVisible();
  await expect(table.getByRole('button', {name: 'Copy fix instructions for react'})).toHaveCount(0);
  await table.getByRole('button', {name: 'Copy fix instructions for express'}).click();
  await expect(page.getByRole('region', {name: 'Notifications'}).getByText('Fix instructions copied').first()).toBeVisible();
  const markdown = await clipboard(page);
  expect(markdown).toContain('## express');
  expect(markdown).not.toContain('## Node.js');
  expect(markdown).not.toContain('Not included, needs a person');

  await panel.getByRole('button', {name: 'Import package file'}).click();
  await expect(page.getByRole('dialog', {name: 'Import a package file'})).toBeVisible();
});

test('Archive sits in the "More actions" menu: it asks first, archives, and offers Undo', async ({page, request}) => {
  const {people} = (await (await request.get('/api/people', {headers: API})).json()) as {people: {id: string; status: string}[]};
  const name = `Mockup Archive ${randomUUID().slice(0, 6)}`;
  const created = await request.post('/api/apps', {headers: {...API, 'idempotency-key': randomUUID()}, data: {name, kind: 'in_house', criticality: 'low', ownerId: people.find((person) => person.status === 'active')!.id}});
  const {app} = (await created.json()) as {app: {id: string}};
  await page.goto(`/applications/${app.id}`);
  await page.getByRole('button', {name: 'More actions'}).click();
  await page.getByRole('menuitem', {name: 'Archive'}).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText('alerts stop');
  await confirm.getByRole('button', {name: 'Archive application'}).click();
  await expect(page).toHaveURL(/\/applications$/);
  await page.getByRole('region', {name: 'Notifications'}).getByRole('button', {name: 'Undo'}).click();
  await expect(page.getByText(`${name} is active again`).first()).toBeVisible();
});

test('a deadline in Open notices shows when it is due and "Record decision", which opens the Licences tab', async ({browser}) => {
  const {page, token} = await signedInSession(browser, await freshWorkspaceAdmin());
  const post = async (path: string, data?: unknown) => {
    const response = await page.request.post(path, {headers: {authorization: `Bearer ${token}`, 'idempotency-key': randomUUID()}, data});
    expect(response.ok(), `${path} ${await response.text()}`).toBe(true);
    return response.json();
  };
  const owner = await post('/api/people', {name: 'Robin Contract', email: `robin.${randomUUID().slice(0, 8)}@example.test`});
  const {app} = (await post('/api/apps', {name: 'Desk Booker', kind: 'saas', vendor: 'Deskly', ownerId: owner.person.id})) as {app: {id: string}};
  const renewal = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
  await post(`/api/apps/${app.id}/contract`, {renewalDate: renewal, isAutoRenew: true, noticePeriodDays: 30, timeZone: 'UTC', deadlineOverride: null});

  await page.goto(`/applications/${app.id}`);
  const panel = hero(page);
  await expect(panel.getByText('Notice deadline passed with no decision', {exact: false})).toBeVisible();
  await expect(panel.getByText('Passed', {exact: true}), 'the deadline tag in place of a severity pill').toBeVisible();
  await expect(panel.getByRole('button', {name: /^Copy fix instructions/}), 'nothing here is fixed by a code change').toHaveCount(0);
  await expect(panel.getByRole('link', {name: 'Record decision'})).toHaveAttribute('data-variant', 'primary');
  await panel.getByRole('link', {name: 'Record decision'}).click();
  await expect(page).toHaveURL(/tab=licence/);
  await expect(page.getByRole('tab', {name: 'Licences', selected: true})).toBeVisible();
  await expect(page.getByRole('heading', {name: 'Contract and deadlines'})).toBeVisible();
  await page.context().close();
});

test('fits 360, 768 and 1280 px with no sideways scroll, and passes axe at each', async ({page, request}) => {
  await openPortal(page, request);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    await expectNoHorizontalScroll(page);
    await expectNoAxeViolations(page);
  }
  await captureAtAllWidths(page, 'app-detail-mockup');
});
