import {writeFileSync} from 'node:fs';
import {expect, test} from '@playwright/test';
import {E2E} from './e2e-config';
import {firstNewReviewRow, markReviewing, todayRows} from './overview-helpers';

test('Journey A: the Overview leads with what needs you today; acting on the top item keeps it visible with its new status', async ({page, request}) => {
  const started = Date.now();
  await page.goto('/');
  await expect(page.getByRole('heading', {level: 1, name: 'Overview'})).toBeVisible();
  const loadMs = await page.evaluate(() => {
    const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    return Math.round(navigation.domContentLoadedEventEnd);
  });
  writeFileSync(`${E2E.artifactsDir}/overview-load.json`, JSON.stringify({domContentLoadedMs: loadMs, wallMs: Date.now() - started}));

  // When data was last good, then the urgent count (spec Journey A step 1).
  await expect(page.getByText(/^(Checked .+|No source has been checked yet|No source answered on the last check)$/)).toBeVisible();
  const count = page.getByRole('heading', {level: 2, name: /^\d+ needs? you today$/});
  await expect(count).toBeVisible();
  const countBefore = await count.textContent();
  // No metric-card wall and no distribution chart (spec §4.1, §7).
  await expect(page.getByText('Health distribution')).toHaveCount(0);
  await expect(page.getByText('Average health score')).toHaveCount(0);

  const foot = page.getByText(/^Most severe first · /);
  const footBefore = await foot.textContent();
  const {row, matchId, title} = await firstNewReviewRow(page);
  await row.getByRole('link', {name: 'Review notice'}).click();
  await expect(page).toHaveURL(new RegExp(`notice=${matchId}`));
  await expect(page.getByRole('heading', {name: title}).first()).toBeVisible();
  await markReviewing(page, request, matchId);

  // Close the notice (a drawer on narrow screens), then go back with the side nav.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('navigation').first().getByRole('link', {name: /^Overview( \d+)?$/}).click();
  await expect(page.getByRole('heading', {level: 1, name: 'Overview'})).toBeVisible();
  // The acted-on item is still listed, with its new status; it still needs you, and the in-review count moved.
  await expect(todayRows(page).filter({hasText: title})).toContainText('· Reviewing');
  await expect(count).toHaveText(countBefore!);
  await expect(foot).not.toHaveText(footBefore!);
  expect(loadMs).toBeLessThan(5000);
});
