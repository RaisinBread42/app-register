import {expect, test, type APIRequestContext, type Page} from '@playwright/test';
import {expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/**
 * [119] The Edit application page matches Figma 05: the form in a card, "On this page" beside it on desktop and below
 * it otherwise, each link landing on its section, at 360, 768 and 1280 px and in light and dark. From the round 1
 * adversarial review (ADV119-E1, E2, E4, E5). Seeded demo workspace, read only. Fictional data only.
 */

const API = {authorization: `Bearer ${process.env.APP_REGISTER_API_KEY}`};
const WIDTHS = [360, 768, 1280];

async function openEdit(page: Page, request: APIRequestContext, name = 'Northwind Portal') {
  const {apps} = (await (await request.get('/api/apps', {headers: API})).json()) as {apps: {id: string; name: string}[]};
  const app = apps.find((row) => row.name === name);
  if (!app) throw new Error(`no active app named ${name}`);
  const response = await page.goto(`/applications/${app.id}/edit`);
  return response?.status() ?? 0;
}

const cardOf = (page: Page, heading: string) => page.getByRole('heading', {name: heading}).locator('xpath=ancestor::*[contains(@class, "astryx-card")][1]');

test('ADV119-E1: the edit page opens (200) with its form and "Save changes", and no page error', async ({page, request}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  expect(await openEdit(page, request), 'the edit page answers 200').toBe(200);
  await expect(page.getByRole('heading', {level: 1, name: 'Edit Northwind Portal'})).toBeVisible();
  await expect(page.getByRole('heading', {level: 2, name: 'Identity and ownership'})).toBeVisible();
  await expect(page.getByRole('button', {name: 'Save changes'})).toBeVisible();
  expect(errors, 'no uncaught page errors').toEqual([]);
});

test('ADV119-E2: every "On this page" link points at its section heading, in form order, and lands on it', async ({page, request}) => {
  await openEdit(page, request);
  const links = page.getByRole('navigation', {name: 'Sections of the form'}).getByRole('link');
  await expect(links).toHaveCount(3);
  const targets = await links.evaluateAll((anchors) =>
    anchors.map((anchor) => {
      const hash = new URL((anchor as HTMLAnchorElement).href).hash.slice(1);
      const target = document.getElementById(hash);
      return {text: anchor.textContent?.trim(), hash, tag: target?.tagName ?? null, targetText: target?.textContent?.trim() ?? null};
    }),
  );
  for (const target of targets) {
    expect(target.tag, `#${target.hash} is a heading`).toBe('H2');
    expect(target.targetText, `#${target.hash} is the "${target.text}" heading`).toBe(target.text);
  }
  await links.nth(2).click();
  await expect(page).toHaveURL(/#runtime$/);
  await expect(page.getByRole('heading', {level: 2, name: 'Runtime'})).toBeInViewport();
});

for (const width of WIDTHS) {
  test(`ADV119-E4: at ${width} px no sideways scroll; "On this page" stays on screen, below the form on a phone`, async ({page, request}) => {
    await page.setViewportSize({width, height: 900});
    await openEdit(page, request);
    await expect(page.getByRole('button', {name: 'Save changes'})).toBeVisible();
    await expectNoHorizontalScroll(page);
    const form = (await cardOf(page, 'Identity and ownership').boundingBox())!;
    const guide = (await cardOf(page, 'On this page').boundingBox())!;
    if (width === WIDTHS[0]) {
      expect(guide.y, 'stacked below the form on a phone').toBeGreaterThanOrEqual(form.y + form.height);
    }
    expect(guide.x + guide.width, 'the guide stays on screen').toBeLessThanOrEqual(width);
  });
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`with the system set to ${colorScheme}`, () => {
    test.use({colorScheme});
    test(`ADV119-E5: the edit page has no WCAG A/AA violations, contrast included, in ${colorScheme}`, async ({page, request}) => {
      await openEdit(page, request);
      await expect(page.getByRole('button', {name: 'Save changes'})).toBeVisible();
      await expectNoAxeViolations(page);
    });
  });
}
