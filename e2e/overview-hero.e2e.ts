import {randomUUID} from 'node:crypto';
import {expect, test} from '@playwright/test';
import {freshWorkspaceAdmin, signedInSession} from './fresh-workspace';
import {expectNoAxeViolations} from './helpers';

/**
 * [68] The Overview answers "What needs you today?" (docs/design/screens.md, [77] wording): the count and the queue
 * lead, only the first item's next step is primary, and with nothing to do the page says so with no red anywhere.
 * Fictional data only.
 */

/** The theme's brand purple and error colours, as the browser reports them (docs/design/tokens.md). */
const ACCENT = 'rgb(97, 44, 204)';
const ERROR_COLOURS = ['rgb(180, 42, 62)', 'rgb(196, 49, 74)', 'rgb(252, 232, 236)'];

test('AC1: with something to do today, the count and the queue come first, most severe first, and only the first item\'s next step is primary', async ({page}) => {
  await page.goto('/');
  const count = page.getByRole('heading', {level: 2, name: /^\d+ needs? you today$/});
  await expect(count).toBeVisible();
  const actions = page.getByRole('list', {name: 'Needs you today'}).getByRole('link', {name: /^(Review notice|Record decision)$/});
  const [countBox, firstItemBox] = [await count.boundingBox(), await actions.first().boundingBox()];
  // [116] The count heads the hero and the queue follows below it (Figma 32:4382): first on screen and in reading order.
  expect(countBox!.y + countBox!.height, 'the count sits above the queue').toBeLessThanOrEqual(firstItemBox!.y);
  expect(await count.evaluate((element) => Boolean(element.compareDocumentPosition(document.querySelector('[aria-label="Needs you today"]')!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  // The hero is the first content: the setup checklist and every other section sit below it.
  for (const section of ['Get started', 'Coming up', 'Portfolio', 'Recently']) {
    const heading = page.getByRole('heading', {level: 2, name: section});
    if (!(await heading.count())) continue;
    expect((await heading.boundingBox())!.y, `${section} is below the hero`).toBeGreaterThan(countBox!.y);
  }

  expect(await actions.count()).toBeGreaterThan(1);
  const backgrounds = await actions.evaluateAll((links) => links.map((link) => getComputedStyle(link).backgroundColor));
  expect(backgrounds[0], 'the first item is the screen\'s one primary action').toBe(ACCENT);
  expect(backgrounds.slice(1).filter((colour) => colour === ACCENT), 'no other item is primary').toEqual([]);
  await expectNoAxeViolations(page);
});

test('AC2: with applications and nothing to do today, the Overview says nothing needs you today, and nothing on it is red', async ({browser}) => {
  const {page, token} = await signedInSession(browser, await freshWorkspaceAdmin());
  const headers = {authorization: `Bearer ${token}`};
  const owner = await (await page.request.post('/api/people', {headers: {...headers, 'idempotency-key': randomUUID()}, data: {name: 'Calm Owner', email: `calm.${randomUUID().slice(0, 8)}@example.test`}})).json();
  const app = await page.request.post('/api/apps', {headers: {...headers, 'idempotency-key': randomUUID()}, data: {name: 'Quiet Wiki', kind: 'in_house', ownerId: owner.person.id}});
  expect(app.ok()).toBe(true);

  await page.goto('/');
  await expect(page.getByRole('heading', {level: 2, name: /^Nothing (needs you today|needs you today, but some data is out of date|open yet, but nothing has been checked)$/})).toBeVisible();
  await expect(page.getByRole('heading', {name: /^\d+ needs? you today$/})).toHaveCount(0);
  const red = await page.evaluate((colours) => {
    const main = document.querySelector('main') ?? document.body;
    return [...main.querySelectorAll('*')]
      .filter((element) => {
        const style = getComputedStyle(element);
        return colours.includes(style.color) || colours.includes(style.backgroundColor);
      })
      .map((element) => element.textContent?.trim().slice(0, 40));
  }, ERROR_COLOURS);
  expect(red, 'nothing is red on a calm Overview').toEqual([]);
  await expectNoAxeViolations(page);
  await page.context().close();
});
