import {expect, test, type APIRequestContext, type Page} from '@playwright/test';
import {expectNoAxeViolations} from './helpers';
import {THEME} from './theme-colours';

/**
 * [71] The application page answers "Is this application healthy, and why?" (docs/design/screens.md): its open notices
 * lead as a count with a severity breakdown, the score supports in a card of its own with what lowers it, and the
 * first next step is the page's one primary action. Runs on the seeded demo workspace. Fictional data only.
 */

const API = {authorization: `Bearer ${process.env.APP_REGISTER_API_KEY}`};
const ACCENT = THEME.accent;
const WORDS = '(critical of \\d+ open notices?|open notices?, none critical|open notices)';
const HEADLINE = new RegExp(`^\\d+ ${WORDS}$`);
/** The same headline inside a longer text, such as the whole hero's. */
const HEADLINE_IN = new RegExp(`\\d+ ${WORDS}`);

async function openApp(page: Page, request: APIRequestContext, name: string) {
  const {apps} = (await (await request.get('/api/apps', {headers: API})).json()) as {apps: {id: string; name: string}[]};
  await page.goto(`/applications/${apps.find((app) => app.name === name)!.id}`);
  await expect(page.getByRole('heading', {level: 1, name})).toBeVisible();
}

test('AC1: the hero leads with the open notices as a count and a severity breakdown, not the score', async ({page, request}) => {
  await openApp(page, request, 'Northwind Portal');
  const headline = page.getByText(HEADLINE);
  await expect(headline).toBeVisible();
  for (const severity of ['Critical', 'High', 'Medium', 'Low and info']) {
    await expect(page.getByText(new RegExp(`^${severity} \\d+$`))).toBeVisible();
  }
  const hero = page.getByRole('heading', {level: 2, name: /^Open notices/}).locator('xpath=ancestor::*[contains(@class, "astryx-card")][1]');
  await expect(hero, 'the hero holds the count and the queue').toContainText(HEADLINE_IN);
  await expect(hero, 'no score in the hero').not.toContainText('/ 100');
  const scoreCard = page.getByRole('heading', {level: 2, name: 'Health score'});
  expect((await headline.boundingBox())!.y, 'the count comes before the score').toBeLessThan((await scoreCard.boundingBox())!.y);
  await expectNoAxeViolations(page);
});

test('AC2: the score shows in its own card, with its word and what lowers it', async ({page, request}) => {
  await openApp(page, request, 'Northwind Portal');
  const card = page.getByRole('heading', {level: 2, name: 'Health score'}).locator('xpath=ancestor::*[contains(@class, "astryx-card")][1]');
  await expect(card).toContainText('/ 100');
  await expect(card).toContainText('Contributing findings');
  await expect(card).toContainText(/Needs attention|Critical|Healthy/);
  // [77] The full breakdown is behind "How the score works".
  await card.getByRole('button', {name: 'How the score works'}).click();
  await expect(card).toContainText('Starting score');
  await expect(card).toContainText(/−\d+ pts/);
});

test('AC3: the page has one primary button, the first "Review notice"', async ({page, request}) => {
  await openApp(page, request, 'Northwind Portal');
  const primaries = await page.evaluate((accent) => {
    const main = document.querySelector('main, [role="main"]') ?? document.body;
    const filled = [...main.querySelectorAll('*')].filter((element) => element.getBoundingClientRect().height >= 20 && element.checkVisibility() && getComputedStyle(element).backgroundColor === accent);
    return [...new Set(filled.map((element) => element.closest('button, a')?.textContent?.trim() ?? element.tagName))];
  }, ACCENT);
  expect(primaries).toEqual(['Review notice']);
});
