import {expect, test, type Page} from '@playwright/test';
import {expectNoAxeViolations} from './helpers';
import {THEME} from './theme-colours';

/**
 * [70] Notices answers "What changed or is due, and what do I do about it?" (docs/design/screens.md): the inbox is
 * grouped by urgency, and the open notice shows what to do and its actions before the evidence, with one primary
 * action. Runs on the seeded demo workspace. Fictional data only.
 */

/** The theme's colours as the browser reports them, read from the built theme (theme-colours.ts). */
const ACCENT = THEME.accent;
const TEXT_ERROR = THEME.textError;
const TEXT_WARNING = THEME.textWarning;

const top = async (page: Page, text: RegExp) => (await page.getByRole('heading', {level: 2, name: text}).boundingBox())!.y;
/** [77] On a wide screen (the default 1280 px) the open notice sits in a panel beside the list. */
const panel = (page: Page) => page.getByRole('region', {name: 'Selected notice'});

test('AC1: the inbox is grouped High priority, Due soon, To look at, each headed in its state\'s colour; the header counts what to act on now', async ({page}) => {
  await page.goto('/notices');
  await expect(page.getByText(/^\d+ open · \d+ high-priority notices? · /)).toBeVisible();
  await expect(page.getByRole('radio', {name: /^Open/, checked: true})).toBeVisible();
  const [actNow, dueSoon, toLookAt] = [/^High priority · \d+$/, /^Due soon · \d+$/, /^To look at · \d+$/];
  const tops = [await top(page, actNow), await top(page, dueSoon), await top(page, toLookAt)];
  expect(tops, 'High priority, then Due soon, then To look at').toEqual([...tops].sort((a, b) => a - b));
  expect(await page.getByRole('heading', {level: 2, name: actNow}).evaluate((element) => getComputedStyle(element).color)).toBe(TEXT_ERROR);
  expect(await page.getByRole('heading', {level: 2, name: dueSoon}).evaluate((element) => getComputedStyle(element).color)).toBe(TEXT_WARNING);
  // The most severe notice leads the first group; the seeded deadlines are due soon.
  const first = page.locator('a[data-inbox-row]').first();
  await expect(first).toHaveText('Demo advisory: request smuggling in the router');
  const deadline = page.locator('a[data-inbox-row]', {hasText: 'Brightdesk: cancellation deadline'});
  expect((await deadline.boundingBox())!.y).toBeGreaterThan(tops[1]);
  await expectNoAxeViolations(page);
});

test('AC1/AC2: the open notice shows What to do and its actions before the evidence, with one primary action', async ({page}) => {
  await page.goto('/notices');
  await page.locator('a[data-inbox-row]', {hasText: 'prototype pollution'}).click();
  const drawer = panel(page);
  await expect(drawer.getByRole('heading', {level: 2})).toContainText('prototype pollution');
  const y = async (name: string) => (await drawer.getByText(name, {exact: true}).boundingBox())!.y;
  const reviewing = (await drawer.getByRole('button', {name: 'Mark reviewing'}).boundingBox())!.y;
  const affects = (await drawer.getByText(/^Affects /).boundingBox())!.y;
  expect(affects, 'the application comes before What to do').toBeLessThan(await y('What to do'));
  expect(reviewing, 'the actions sit under What to do').toBeGreaterThan(await y('What to do'));
  expect(reviewing, 'the actions come before the evidence').toBeLessThan(await y('What happened'));
  expect(await y('What happened')).toBeLessThan(await y('Source'));

  const primaries = await drawer.evaluate((root, accent) => {
    const filled = [...root.querySelectorAll('*')].filter((element) => element.getBoundingClientRect().height >= 20 && element.checkVisibility() && getComputedStyle(element).backgroundColor === accent);
    return [...new Set(filled.map((element) => element.closest('button, a')?.textContent?.trim() ?? element.tagName))];
  }, ACCENT);
  expect(primaries).toEqual(['Mark reviewing']);
  await expectNoAxeViolations(page);
});
