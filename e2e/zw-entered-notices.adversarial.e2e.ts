import {randomUUID} from 'node:crypto';
import {expect, test, type APIRequestContext} from '@playwright/test';
import {expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/**
 * [36] Adversarial review of licensing and pricing notices entered by a person. Each test makes
 * its own apps and archives them at the end, so other suites keep their counts.
 */

const API = {authorization: `Bearer ${process.env.APP_REGISTER_API_KEY}`};
const SHOTS = 'e2e-artifacts/screenshots';

async function post(request: APIRequestContext, path: string, data?: unknown) {
  const response = await request.post(path, {headers: {...API, 'idempotency-key': randomUUID()}, data});
  expect(response.status(), `${path} ${await response.text()}`).toBeLessThan(300);
  return response.json();
}

async function newApp(request: APIRequestContext, prefix: string): Promise<{id: string; name: string}> {
  const {people} = (await (await request.get('/api/people', {headers: API})).json()) as {people: {id: string}[]};
  const name = `${prefix} ${randomUUID().slice(0, 6)}`;
  return {id: (await post(request, '/api/apps', {name, kind: 'saas', ownerId: people[0].id})).app.id as string, name};
}

const enter = (request: APIRequestContext, appIds: string[], title: string) =>
  post(request, '/api/notices', {category: 'pricing', severity: 'high', title, summary: 'From £10 to £10.80 a seat.', effectiveOn: '2027-01-01', appIds});

test('ADV-E1 the inbox row of an entered notice does not claim it was "Last checked" (nothing checks it)', async ({page, request}) => {
  const app = await newApp(request, 'Adv Inbox');
  const title = `Price rise (${app.name})`;
  await enter(request, [app.id], title);

  await page.goto('/notices');
  const row = page.getByRole('listitem').filter({has: page.getByRole('link', {name: title})});
  await expect(row).toBeVisible();
  await page.screenshot({path: `${SHOTS}/adv36-inbox-row.png`, fullPage: true});
  // Found: a "Last checked" column showed the time it was entered. [77] A row says the application and when it was
  // found; the open notice says who it came from.
  await expect(row).not.toContainText(/checked/i);
  await page.getByRole('link', {name: title}).click();
  const source = page.getByRole('region', {name: 'Selected notice'}).getByText(/^Entered by a person · Entered /);
  await expect(source).toBeVisible();
  await expect(source).not.toContainText(/checked/i);
  await post(request, `/api/apps/${app.id}/archive`);
});

test('ADV-E2 a refused link is shown in the dialog; two notices added one after the other are both stored', async ({page, request}) => {
  const app = await newApp(request, 'Adv Twice');
  const first = `First rise (${app.name})`;
  const second = `Second rise (${app.name})`;
  await page.goto('/notices');

  const add = async (title: string, link: string | null) => {
    await page.getByRole('button', {name: 'Add a notice'}).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', {name: /^Applications it affects/}).click();
    await page.getByRole('option', {name: app.name}).click();
    await page.keyboard.press('Escape');
    await dialog.getByRole('textbox', {name: /^Title/}).fill(title);
    await dialog.getByRole('textbox', {name: /^What changed/}).fill('The supplier wrote to say so.');
    if (link) await dialog.getByRole('textbox', {name: /^Link/}).fill(link);
    await dialog.getByRole('button', {name: 'Add notice'}).click();
    return dialog;
  };

  const refused = await add(first, 'http://supplier.example/2027');
  await expect(refused.getByText(/https:\/\//).last()).toBeVisible();
  await page.screenshot({path: `${SHOTS}/adv36-add-refused-link.png`});
  await refused.getByRole('textbox', {name: /^Link/}).fill('https://supplier.example/2027');
  await refused.getByRole('button', {name: 'Add notice'}).click();
  await expect(refused).toBeHidden();

  const again = await add(second, null);
  await expect(again).toBeHidden();
  await expect(page.getByRole('link', {name: first})).toBeVisible();
  await expect(page.getByRole('link', {name: second})).toBeVisible();
  const {notices} = (await (await request.get(`/api/notices?appId=${app.id}`, {headers: API})).json()) as {notices: {title: string}[]};
  expect(notices.map((notice) => notice.title).sort()).toEqual([first, second]);
  await post(request, `/api/apps/${app.id}/archive`);
});

test('ADV-E3 the drawer links an entered notice to one more application, which then counts it on its pricing health', async ({page, request}) => {
  const one = await newApp(request, 'Adv Link One');
  const two = await newApp(request, 'Adv Link Two');
  const title = `Shared rise (${one.name})`;
  const {notice} = await enter(request, [one.id], title);

  await page.goto('/notices');
  await page.getByRole('link', {name: title}).click();
  // [77] On a wide screen the notice opens in a panel beside the list.
  const drawer = page.getByRole('region', {name: 'Selected notice'});
  await expect(drawer.getByRole('heading', {level: 2, name: title})).toBeVisible();
  await drawer.getByRole('button', {name: 'Link to more applications'}).click();
  await drawer.getByRole('button', {name: /^Also affects/}).click();
  await page.getByRole('option', {name: two.name}).click();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeVisible();
  await expectNoAxeViolations(page);
  await page.screenshot({path: `${SHOTS}/adv36-drawer-link.png`});
  await drawer.getByRole('button', {name: 'Link applications'}).click();
  await expect(drawer.getByRole('button', {name: 'Link applications'})).toBeHidden({timeout: 10_000});
  await page.screenshot({path: `${SHOTS}/adv36-drawer-linked.png`});

  const linked = (await (await request.get(`/api/notices/${notice.id}`, {headers: API})).json()) as {notice: {matches: {app: {name: string}}[]}};
  expect(linked.notice.matches.map((match) => match.app.name).sort()).toEqual([one.name, two.name].sort());
  const {app} = (await (await request.get(`/api/apps/${two.id}`, {headers: API})).json()) as {app: {health: {dimensions: {pricing: unknown}}}};
  expect(app.health.dimensions.pricing).not.toBeNull();
  await post(request, `/api/apps/${one.id}/archive`);
  await post(request, `/api/apps/${two.id}/archive`);
});

test('ADV-E4 at 360 px the add dialog opens by keyboard, passes axe, does not scroll sideways, and Escape gives focus back to "Add a notice"', async ({page}) => {
  await page.setViewportSize({width: 360, height: 780});
  await page.goto('/notices');
  const button = page.getByRole('button', {name: 'Add a notice'});
  await button.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Coverage is manual')).toBeVisible();
  await expectNoAxeViolations(page);
  await expectNoHorizontalScroll(page);
  await page.screenshot({path: `${SHOTS}/adv36-add-360.png`, fullPage: true});
  const severity = dialog.getByRole('combobox', {name: /^Severity/});
  await severity.scrollIntoViewIfNeeded();
  await expect(severity).toBeInViewport();
  await page.screenshot({path: `${SHOTS}/adv36-add-360-scrolled.png`});
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(button).toBeFocused();
});

test('ADV-E5 the application page says plainly that pricing is entered by hand, never that it was checked', async ({page, request}) => {
  const app = await newApp(request, 'Adv Detail');
  await enter(request, [app.id], `Rise (${app.name})`);
  await page.goto(`/applications/${app.id}`);
  // [77] The page has loaded (the entered price scores it, so it no longer reads "Not monitored").
  await expect(page.getByRole('heading', {level: 1, name: app.name})).toBeVisible();
  await page.screenshot({path: `${SHOTS}/adv36-app-detail.png`, fullPage: true});
  // Found: "Based on pricing (1 of 3 checks); dependencies and hosting not checked yet. Licence is not monitored: nothing has been entered for it."
  await expect(page.getByText(/pricing \(\d of \d checks\)/)).toHaveCount(0);
  await post(request, `/api/apps/${app.id}/archive`);
});

test('ADV-E6 an application scored only from an entered notice is not told "until then there is no score" beside its score', async ({page, request}) => {
  const app = await newApp(request, 'Adv Checklist');
  await enter(request, [app.id], `Rise (${app.name})`);
  await page.goto(`/applications/${app.id}`);
  await expect(page.getByText('88', {exact: true}).first()).toBeVisible();
  // Found: the setup checklist still says "Happens on the next check once hosting or dependencies are recorded; until then there is no score." under a score of 88.
  await expect(page.getByText(/until then there is no score/)).toHaveCount(0);
  await post(request, `/api/apps/${app.id}/archive`);
});
