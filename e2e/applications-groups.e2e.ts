import {expect, test, type Locator, type Page} from '@playwright/test';
import {expectNoAxeViolations} from './helpers';
import {THEME} from './theme-colours';

/**
 * [69] Applications answers "What do we manage, and which ones need help?" (docs/design/screens.md): the view switch
 * and the search come first, the list is grouped with the apps that need help first, one primary action, and healthy
 * rows stay quiet. [117] The view switch is tabs and each row's status is a dot and a word in its state's colour, as
 * the Figma frame (30:2598) shows. Runs on the seeded demo workspace. Fictional data only.
 */

/** The theme's colours as the browser reports them, read from the built theme (theme-colours.ts). */
const ACCENT = THEME.accent;
const TEXT_PRIMARY = THEME.textPrimary;
const TEXT_WARNING = THEME.textWarning;
const TEXT_ERROR = THEME.textError;
const TEXT_SUCCESS = THEME.textSuccess;

/** The first background that is not transparent, from the element up: what the eye sees behind it. */
const backgroundBehind = (locator: Locator) =>
  locator.evaluate((element) => {
    for (let node: Element | null = element; node; node = node.parentElement) {
      const colour = getComputedStyle(node).backgroundColor;
      if (colour !== 'rgba(0, 0, 0, 0)' && colour !== 'transparent') return colour;
    }
    return getComputedStyle(document.body).backgroundColor;
  });
const pageBackground = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
/** A coloured fill behind the element inside its table cell (a pill), or null when it sits on the row as plain text. */
const fillInCell = (locator: Locator) =>
  locator.evaluate((element) => {
    for (let node: Element | null = element; node && node.tagName !== 'TD'; node = node.parentElement) {
      const colour = getComputedStyle(node).backgroundColor;
      if (colour !== 'rgba(0, 0, 0, 0)' && colour !== 'transparent') return colour;
    }
    return null;
  });
const row = (page: Page, name: string) => page.getByRole('table', {name: 'Applications'}).locator('tbody tr').filter({has: page.getByRole('link', {name, exact: true})});

test('AC1: the view switch and the search come first; by default the list is grouped Need attention, Not monitored, Looking good, each header on the list\'s surface in its state\'s colour', async ({page}) => {
  await page.goto('/applications');
  const tabs = page.getByRole('tablist', {name: 'Applications view'});
  const search = page.getByRole('textbox', {name: 'Filter applications by name'});
  const filters = page.getByRole('combobox', {name: 'Type'});
  await expect(tabs.getByRole('tab', {name: /^All/, selected: true})).toBeVisible();
  const [tabsBox, searchBox, filtersBox] = [await tabs.boundingBox(), await search.boundingBox(), await filters.boundingBox()];
  expect(tabsBox!.y, 'the view switch is above the other filters').toBeLessThan(filtersBox!.y);
  expect(searchBox!.y, 'the search sits beside the view switch, above the other filters').toBeLessThan(filtersBox!.y);

  const headers = [page.getByText(/^Need attention · \d+$/), page.getByText(/^Not monitored · \d+$/), page.getByText(/^Looking good · \d+$/)];
  const tops: number[] = [];
  for (const header of headers) {
    await expect(header).toBeVisible();
    tops.push((await header.boundingBox())!.y);
    expect(await backgroundBehind(header), 'a group header never sits in the page\'s own colour').not.toBe(await pageBackground(page));
    // The list's surface is read from the table.
    expect(await backgroundBehind(header), 'a group header sits on the list\'s own surface').toBe(await backgroundBehind(page.getByRole('table', {name: 'Applications'})));
  }
  expect(tops, 'needs attention first, then not monitored (never below healthy), then looking good').toEqual([...tops].sort((a, b) => a - b));
  expect(await headers[0].evaluate((element) => getComputedStyle(element).color)).toBe(TEXT_WARNING);
  expect(await headers[2].evaluate((element) => getComputedStyle(element).color)).toBe(TEXT_SUCCESS);

  // The first group holds the app with the most severe open notice; a healthy app with nothing open is in Looking good, last.
  const [needsHelp, healthy] = [(await row(page, 'Northwind Portal').boundingBox())!.y, (await row(page, 'Staff Directory').boundingBox())!.y];
  expect(needsHelp).toBeLessThan(tops[1]);
  expect(healthy).toBeGreaterThan(tops[2]);
  await expectNoAxeViolations(page);
});

test('AC2: the page has exactly one primary button, Add application', async ({page}) => {
  await page.goto('/applications');
  await expect(page.getByRole('table', {name: 'Applications'})).toBeVisible();
  // Anything visible and button-sized filled with the accent, traced to its control. The selected tab's thin
  // underline is accent by design (brand.md); the closed dialogs' buttons are not on screen.
  const primaries = await page.evaluate((accent) => {
    // [115] The shell's content is AppShell's role="main" region; the side nav (and its brand tile) is outside it.
    const main = document.querySelector('main, [role="main"]') ?? document.body;
    const filled = [...main.querySelectorAll('*')].filter((element) => {
      const box = element.getBoundingClientRect();
      return box.height >= 20 && element.checkVisibility() && getComputedStyle(element).backgroundColor === accent;
    });
    return [...new Set(filled.map((element) => element.closest('button, a')?.textContent?.trim() ?? element.tagName))];
  }, ACCENT);
  expect(primaries).toEqual(['Add application']);
});

test('AC3: healthy rows are quieter than rows that need attention, and every state has a word', async ({page}) => {
  await page.goto('/applications');
  const healthy = row(page, 'Staff Directory');
  const needsHelp = row(page, 'Northwind Portal');
  await expect(healthy.getByText('Healthy', {exact: true})).toBeVisible();
  // [77] A critical score says "Critical" (the mockup's "48 Critical"), with "stale since …" once its reading is stale.
  await expect(needsHelp.getByRole('cell').nth(3), 'the Health cell').toContainText(/\d+\s*Critical/);
  // [77] A score that needs attention reads in its state's colour (amber, or red when critical); a healthy score is plain
  // text, with no fill, beside its small badge.
  const needsHelpScore = needsHelp.getByText(/^\d+$/).first();
  expect([TEXT_WARNING, TEXT_ERROR], 'the score that needs attention is coloured').toContain(await needsHelpScore.evaluate((element) => getComputedStyle(element).color));
  // [117] Its Status says so too: a notice's severity badge (as on Notices) or the health's dot, never in a calm state.
  // A healthy row's status is the small "No active issues" in green, with no fill.
  const needsHelpState = await needsHelp.getByRole('cell').nth(1).locator('[data-variant]').first().getAttribute('data-variant');
  expect(['error', 'red', 'warning', 'yellow'], 'the status that needs attention is in a warning or error state').toContain(needsHelpState);
  const healthyStatus = healthy.getByRole('cell').nth(1).getByText('No active issues', {exact: true});
  expect(await healthyStatus.evaluate((element) => getComputedStyle(element).color), 'the healthy status is calm').toBe(TEXT_SUCCESS);
  expect(await fillInCell(healthyStatus), 'the healthy status has no fill').toBeNull();
  const healthyScore = healthy.getByText(/^\d+$/).first();
  expect(await healthyScore.evaluate((element) => getComputedStyle(element).color), 'the healthy score is plain text').toBe(TEXT_PRIMARY);
  expect(await fillInCell(healthyScore), 'the healthy score has no fill').toBeNull();
  // Every row's health says what it is in words.
  const words = await page.getByRole('table', {name: 'Applications'}).locator('tbody tr').filter({has: page.getByRole('link')}).allInnerTexts();
  for (const text of words) {
    expect(text, text.slice(0, 60)).toMatch(/Healthy|Needs attention|Critical|Not monitored|No score yet|Check failed|stale/i);
  }
});

test('AC4: the view switch keeps its view in the URL: Needs attention shows only that group, survives a reload, and All restores the list', async ({page}) => {
  await page.goto('/applications');
  await page.getByRole('tab', {name: /^Needs attention/}).click();
  await expect(page).toHaveURL(/[?&]attention=1/);
  await expect(page.getByText(/^Looking good · \d+$/)).toHaveCount(0);
  await expect(row(page, 'Staff Directory')).toHaveCount(0);
  await expect(row(page, 'Northwind Portal')).toHaveCount(1);
  await page.reload();
  await expect(page.getByRole('tab', {name: /^Needs attention/, selected: true})).toBeVisible();
  await expect(row(page, 'Staff Directory')).toHaveCount(0);
  await expectNoAxeViolations(page);
  await page.getByRole('tab', {name: /^All/}).click();
  await expect(page).toHaveURL(/\/applications$/);
  await expect(row(page, 'Staff Directory')).toHaveCount(1);
});
