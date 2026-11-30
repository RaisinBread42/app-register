import {randomUUID} from 'node:crypto';
import {expect, test, type APIRequestContext, type Page} from '@playwright/test';
import {VIEWPORTS} from './e2e-config';
import {expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/** ADV-34: adversarial e2e for [34] Contracts and deadlines (Licences tab, Overview, Notices), kept as regression tests. Runs before the zz-/zzz- suites, which archive seeded apps. */

const API = {authorization: `Bearer ${process.env.APP_REGISTER_API_KEY}`};
const SHOTS = process.env.ADV_SHOTS_DIR ?? 'e2e-artifacts/screenshots';
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

async function post(request: APIRequestContext, path: string, data?: unknown) {
  const response = await request.post(path, {headers: {...API, 'idempotency-key': randomUUID()}, data});
  expect(response.status(), `${path} ${await response.text()}`).toBeLessThan(300);
  return response.json();
}

async function appIdOf(request: APIRequestContext, name: string): Promise<string> {
  const {apps} = (await (await request.get('/api/apps', {headers: API})).json()) as {apps: {id: string; name: string}[]};
  const app = apps.find((row) => row.name === name);
  if (!app) throw new Error(`no active app named ${name}`);
  return app.id;
}

async function openLicences(page: Page, id: string) {
  await page.goto(`/applications/${id}`);
  await page.getByRole('tab', {name: 'Licences'}).click();
  await expect(page.getByRole('heading', {name: 'Contract and deadlines'})).toBeVisible();
}

const contractCard = (page: Page) => page.getByRole('heading', {name: 'Contract and deadlines'}).locator('xpath=ancestor::*[contains(@class, "astryx-card")][1]');

test('ADV-34-E1 the contract dialog and Licences tab pass axe and do not scroll sideways at 360, 768 and 1280', async ({page, request}) => {
  // Its own app: later suites rely on the seeded apps' dates.
  const {people} = (await (await request.get('/api/people', {headers: API})).json()) as {people: {id: string}[]};
  const id = (await post(request, '/api/apps', {name: `ADV34 Licences ${randomUUID().slice(0, 8)}`, kind: 'saas', ownerId: people[0].id})).app.id as string;
  await post(request, `/api/apps/${id}/contract`, {renewalDate: day(200), isAutoRenew: true, noticePeriodDays: 90, timeZone: 'America/Los_Angeles', deadlineOverride: null});
  await post(request, `/api/apps/${id}/contract`, {renewalDate: day(200), isAutoRenew: true, noticePeriodDays: 60, timeZone: 'America/Los_Angeles', deadlineOverride: null});
  await openLicences(page, id);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize({width: viewport.width, height: viewport.height});
    // [77] The tabs sit below About and the score now, so clicking one scrolls the page. Each width starts at the top: at
    // 360 px, partly scrolled, the shell's fixed header covers the top bar's "About this data" button (a shell matter).
    await page.evaluate(() => window.scrollTo(0, 0));
    await expectNoHorizontalScroll(page);
    await expectNoAxeViolations(page);
    await page.screenshot({path: `${SHOTS}/adv34-licences-${viewport.width}.png`, fullPage: true});
    await contractCard(page).getByRole('button', {name: 'Edit contract'}).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expectNoAxeViolations(page);
    await page.screenshot({path: `${SHOTS}/adv34-contract-dialog-${viewport.width}.png`, fullPage: true});
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  }
});

test('ADV-34-E2 a time zone can be picked from hundreds by keyboard, and the preview names it', async ({page, request}) => {
  const id = await appIdOf(request, 'Inkpad CRM');
  await openLicences(page, id);
  await contractCard(page).getByRole('button', {name: /^(Add|Edit) contract$/}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Renewal date', {exact: true}).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(day(120));
  await page.keyboard.press('Tab');
  await dialog.getByRole('spinbutton', {name: 'Notice period (days)'}).fill('30');
  await page.keyboard.press('Tab');
  const zone = dialog.getByRole('button', {name: /^Contract time zone/});
  await zone.focus();
  await page.keyboard.type('Los_Ang');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(dialog.getByText(/end of day America\/Los_Angeles/)).toBeVisible();
  await page.screenshot({path: `${SHOTS}/adv34-timezone-picked.png`, fullPage: true});
  await page.keyboard.press('Escape');
});

test('ADV-34-E3 a time zone saved through the API in another case shows in the contract form, not an empty selector', async ({page, request}) => {
  const id = await appIdOf(request, 'Payroll Bridge');
  await post(request, `/api/apps/${id}/contract`, {renewalDate: day(150), noticePeriodDays: 30, timeZone: 'europe/london'});
  await openLicences(page, id);
  await contractCard(page).getByRole('button', {name: 'Edit contract'}).click();
  const dialog = page.getByRole('dialog');
  const zone = dialog.getByRole('button', {name: /^Contract time zone/});
  await page.screenshot({path: `${SHOTS}/adv34-timezone-noncanonical.png`, fullPage: true});
  await expect(zone).toContainText(/london/i);
  await page.keyboard.press('Escape');
});

test('ADV-34-E4 a decision without a note keeps the dialog open and says why', async ({page, request}) => {
  const id = await appIdOf(request, 'Room Booker');
  await post(request, `/api/apps/${id}/contract`, {renewalDate: day(10), noticePeriodDays: 30});
  await openLicences(page, id);
  await contractCard(page).getByRole('button', {name: 'Record decision'}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', {name: 'Record decision'}).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/note/i).first()).toBeVisible();
  await page.screenshot({path: `${SHOTS}/adv34-decision-empty-note.png`, fullPage: true});
  await expectNoAxeViolations(page);
  await page.keyboard.press('Escape');
});

test('ADV-34-E5 a passed deadline with no decision is on the Overview and in Notices under Deadline', async ({page, request}) => {
  // Not day(10)/30: contracts.e2e.ts already recorded a decision for that deadline on Room Booker.
  const id = await appIdOf(request, 'Room Booker');
  await post(request, `/api/apps/${id}/contract`, {renewalDate: day(5), noticePeriodDays: 30});
  await page.goto('/');
  // [77] Coming up lists it, with the other passed ones first, as passed with no decision.
  await expect(page.getByRole('list', {name: 'Coming up'}).getByRole('listitem').filter({hasText: 'Room Booker · notice deadline'})).toContainText('Passed with no decision');
  await page.screenshot({path: `${SHOTS}/adv34-overview.png`, fullPage: true});
  await page.goto('/notices');
  await expect(page.getByText(/Room Booker: the cancellation deadline passed on/).first()).toBeVisible();
  await page.screenshot({path: `${SHOTS}/adv34-notices.png`, fullPage: true});
});

test('ADV-34-E6 an archived app\'s Licences tab is read-only', async ({page, request}) => {
  const owner = (await (await request.get('/api/people', {headers: API})).json()).people[0].id as string;
  const {app} = await post(request, '/api/apps', {name: `ADV34 Archived ${Date.now()}`, kind: 'saas', ownerId: owner, renewalDate: day(100), noticeDeadline: day(40)});
  await post(request, `/api/apps/${app.id}/archive`);
  await page.goto(`/applications/${app.id}`);
  await page.getByRole('tab', {name: 'Licences'}).click();
  await expect(page.getByRole('heading', {name: 'Contract and deadlines'})).toBeVisible();
  await expect(contractCard(page).getByRole('button')).toHaveCount(0);
});
