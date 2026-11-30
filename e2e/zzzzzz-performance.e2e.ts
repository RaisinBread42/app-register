import {mkdirSync, writeFileSync} from 'node:fs';
import {expect, test} from '@playwright/test';
import {E2E} from './e2e-config';

/**
 * [47] AC1: performance budgets (spec §11 Performance: "measure real page interactions"), measured on the seeded data
 * with the production build.
 * - Server response: the navigation's request to first byte.
 * - Largest paint: the browser's Largest Contentful Paint once the page has settled. That is the last entry it
 *   reports, read after the network is idle, so the side navigation, which paints first, is never mistaken for the page.
 * - Opening a notice: from the click on a notice in the inbox to it showing ([77] in the panel beside the list; an interaction, not a load).
 * Each page is loaded twice and the second load is measured, so a cold database connection does not count.
 * The results are written to e2e-artifacts/performance.json and recorded in docs/quality/performance.md.
 */

const BUDGET = {serverResponseMs: 1000, largestPaintMs: 2500, openNoticeMs: 1000};
const PAGES = [
  {name: 'Overview', path: '/'},
  {name: 'Applications', path: '/applications'},
  {name: 'Notices', path: '/notices'},
];
/** How long after the network is idle the browser may still report a later, larger paint. */
const SETTLE_MS = 1500;

test('AC1: Overview, Applications and Notices answer and paint within their budgets, and a notice opens within its budget', async ({page}) => {
  const results: {page: string; serverResponseMs: number; largestPaintMs: number}[] = [];
  for (const target of PAGES) {
    await page.goto(target.path);
    await page.goto(target.path);
    await expect(page.getByRole('heading', {level: 1})).toBeVisible();
    await page.waitForLoadState('networkidle');
    const timing = await page.evaluate(async (settleMs) => {
      const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
      let largestPaint = -1;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          largestPaint = Math.max(largestPaint, entry.startTime);
        }
      }).observe({type: 'largest-contentful-paint', buffered: true});
      await new Promise((resolve) => setTimeout(resolve, settleMs));
      return {serverResponseMs: Math.round(navigation.responseStart - navigation.requestStart), largestPaintMs: Math.round(largestPaint)};
    }, SETTLE_MS);
    results.push({page: target.name, ...timing});
  }

  await page.goto('/notices');
  // [77] On a wide screen the first notice already shows beside the list, so open the last one into the panel.
  const row = page.locator('a[data-inbox-row]').last();
  await expect(row).toBeVisible();
  const title = (await row.textContent())!;
  const started = Date.now();
  await row.click();
  await expect(page.getByRole('region', {name: 'Selected notice'}).getByRole('heading', {level: 2, name: title})).toBeVisible();
  const openNoticeMs = Date.now() - started;

  mkdirSync(E2E.artifactsDir, {recursive: true});
  writeFileSync(`${E2E.artifactsDir}/performance.json`, JSON.stringify({budget: BUDGET, results, openNoticeMs}, null, 2));
  console.log(`[47] performance: ${JSON.stringify(results)}; opening a notice: ${openNoticeMs} ms`);
  for (const result of results) {
    expect(result.serverResponseMs, `${result.page}: server response (ms)`).toBeLessThanOrEqual(BUDGET.serverResponseMs);
    expect(result.largestPaintMs, `${result.page}: largest paint was measured`).toBeGreaterThan(0);
    expect(result.largestPaintMs, `${result.page}: largest paint (ms)`).toBeLessThanOrEqual(BUDGET.largestPaintMs);
  }
  expect(openNoticeMs, 'opening a notice (ms)').toBeLessThanOrEqual(BUDGET.openNoticeMs);
});
