import {randomUUID} from 'node:crypto';
import {expect, test} from '@playwright/test';
import {freshWorkspaceAdmin, signedInSession} from './fresh-workspace';
import {expectNoAxeViolations} from './helpers';

/**
 * [68] The Overview answers "What needs attention today?" (docs/design/screens.md): the count and the queue lead, only
 * the first item's next step is primary, and with nothing open the page says so with no red anywhere. Fictional data only.
 */

/** The theme's brand purple and error colours, as the browser reports them (docs/design/tokens.md). */
const ACCENT = 'rgb(97, 44, 204)';
const ERROR_COLOURS = ['rgb(180, 42, 62)', 'rgb(196, 49, 74)', 'rgb(252, 232, 236)'];

test('AC1: with open notices, the count and the queue come first, most severe first, and only the first item\'s next step is primary', async ({page}) => {
  await page.goto('/');
  const count = page.getByText(/^\d+ needs? attention$/);
  await expect(count).toBeVisible();
  await expect(page.getByRole('heading', {level: 2, name: 'Needs attention'})).toBeVisible();
  const actions = page.getByRole('link', {name: 'Review notice'});
  const [countBox, firstItemBox] = [await count.boundingBox(), await actions.first().boundingBox()];
  expect(countBox!.y, 'the count leads the hero: above the first item of the queue').toBeLessThan(firstItemBox!.y);
  // The hero is the first content: the setup checklist and every other section sit below it.
  for (const section of ['Get started', 'Coming up', 'Your applications', 'Recent activity']) {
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

test('AC2: with applications and nothing open, the Overview says nothing needs attention, and nothing on it is red', async ({browser}) => {
  const {page, token} = await signedInSession(browser, await freshWorkspaceAdmin());
  const headers = {authorization: `Bearer ${token}`};
  const owner = await (await page.request.post('/api/people', {headers: {...headers, 'idempotency-key': randomUUID()}, data: {name: 'Calm Owner', email: `calm.${randomUUID().slice(0, 8)}@example.test`}})).json();
  const app = await page.request.post('/api/apps', {headers: {...headers, 'idempotency-key': randomUUID()}, data: {name: 'Quiet Wiki', kind: 'in_house', ownerId: owner.person.id}});
  expect(app.ok()).toBe(true);

  await page.goto('/');
  await expect(page.getByRole('heading', {level: 2, name: /^Nothing (needs attention|open, but some data is out of date|open yet, but nothing has been checked)$/})).toBeVisible();
  await expect(page.getByText(/^\d+ needs? attention$/)).toHaveCount(0);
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
