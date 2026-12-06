import {expect, test, type APIRequestContext, type Page} from '@playwright/test';
import {expectNoAxeViolations} from './helpers';

/**
 * [144] On an application's page the "Open notices" section collapses and expands like an accordion (a long list, such
 * as FutureMe's 64, pushes the tabs down). The header stays; the choice is remembered in this browser across
 * applications and reloads; collapsed, the page never shows two primary actions. Seeded demo workspace, read only.
 * Fictional data only.
 */

const API = {authorization: `Bearer ${process.env.APP_REGISTER_API_KEY}`};
const COLLAPSE = 'Collapse open notices';
const EXPAND = 'Expand open notices';

async function openApp(page: Page, request: APIRequestContext, name: string, query = '') {
  const {apps} = (await (await request.get('/api/apps', {headers: API})).json()) as {apps: {id: string; name: string}[]};
  await page.goto(`/applications/${apps.find((app) => app.name === name)!.id}${query}`);
  await expect(page.getByRole('heading', {level: 1, name})).toBeVisible();
}

const header = (page: Page) => page.getByRole('heading', {level: 2, name: /^Open notices \d+$/});
const toggle = (page: Page, name: string) => page.getByRole('button', {name, exact: true});
const reviewNotice = (page: Page) => page.getByRole('link', {name: 'Review notice', exact: true});
/** The visible primary buttons and links on the page, by their text. */
const primaries = (page: Page) => page.locator(':is(a, button)[data-variant="primary"]:visible').allTextContents();

test('AC1 AC2 AC3 AC4: a keyboard button in the header collapses Open notices, the header stays, and the choice holds after a reload and on another application', async ({page, request}) => {
  test.setTimeout(120_000);
  await openApp(page, request, 'Northwind Portal');
  const collapse = toggle(page, COLLAPSE);
  // AC2: it starts expanded, with the notices as rows.
  await expect(collapse).toHaveAttribute('aria-expanded', 'true');
  const bodyId = await collapse.getAttribute('aria-controls');
  const body = page.locator(`[id="${bodyId}"]`);
  await expect(body).toBeVisible();
  await expect(reviewNotice(page).first()).toBeVisible();

  // AC4: reached by Tab from the header's other action, and pressed with the keyboard.
  await page.getByRole('button', {name: 'Copy fix instructions for all', exact: true}).focus();
  await page.keyboard.press('Tab');
  await expect(collapse).toBeFocused();
  await page.keyboard.press('Enter');

  // AC1: collapsed, the header (title and count) stays and the rest leaves the page.
  const expand = toggle(page, EXPAND);
  await expect(expand).toHaveAttribute('aria-expanded', 'false');
  await expect(expand).toHaveAttribute('aria-controls', bodyId!);
  await expect(expand).toBeFocused();
  await expect(header(page)).toBeVisible();
  await expect(body).toHaveCount(0);
  await expect(reviewNotice(page)).toHaveCount(0);
  await expectNoAxeViolations(page);

  // AC3: remembered in this browser after a reload and on another application.
  await page.reload();
  await expect(toggle(page, EXPAND)).toHaveAttribute('aria-expanded', 'false');
  await expect(header(page)).toBeVisible();
  await openApp(page, request, 'Staff Directory');
  await expect(toggle(page, EXPAND)).toHaveAttribute('aria-expanded', 'false');
  await expect(header(page)).toBeVisible();

  // Expanding again brings the section back, and that is remembered too.
  await toggle(page, EXPAND).press('Space');
  await expect(toggle(page, COLLAPSE)).toHaveAttribute('aria-expanded', 'true');
  await openApp(page, request, 'Northwind Portal');
  await expect(toggle(page, COLLAPSE)).toHaveAttribute('aria-expanded', 'true');
  await expect(reviewNotice(page).first()).toBeVisible();
  await expectNoAxeViolations(page);
});

test('AC5: collapsed, the page never shows two primary actions, and a tab with its own primary action keeps it', async ({page, request}) => {
  await openApp(page, request, 'Northwind Portal');
  expect(await primaries(page), 'expanded, the first "Review notice" is the one primary').toEqual(['Review notice']);
  await toggle(page, COLLAPSE).click();
  await expect(reviewNotice(page)).toHaveCount(0);
  expect(await primaries(page), 'collapsed, no hidden row lends the page a second primary').toEqual([]);

  await openApp(page, request, 'Northwind Portal', '?tab=hosting');
  await expect(toggle(page, EXPAND)).toBeVisible();
  await expect.poll(() => primaries(page), {message: 'the Hosting tab keeps its own primary'}).toEqual(['Add hosting']);
});

test('with storage blocked (a private window), Open notices start expanded and still collapse and expand', async ({page, request}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      },
    });
  });
  await openApp(page, request, 'Northwind Portal');
  await expect(toggle(page, COLLAPSE)).toHaveAttribute('aria-expanded', 'true');
  await toggle(page, COLLAPSE).click();
  await expect(toggle(page, EXPAND)).toHaveAttribute('aria-expanded', 'false');
  await expect(reviewNotice(page)).toHaveCount(0);
  await toggle(page, EXPAND).click();
  await expect(reviewNotice(page).first()).toBeVisible();
});
