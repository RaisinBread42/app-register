/**
 * Adversarial e2e for [28] Overview, kept as regression tests. Runs after the other suites (zz-)
 * because it snoozes, reviews and archives seeded data. [77] Rewritten to the mockup's layout, same intent.
 */
import {randomUUID} from 'node:crypto';
import {expect, test, type Page} from '@playwright/test';
import {firstNewReviewRow, markReviewing, todayRows} from './overview-helpers';

const API = {authorization: `Bearer ${process.env.APP_REGISTER_API_KEY}`};

/** Read only once visible: [38]'s loading state streams first, and the page's text waits hidden until it is swapped in. */
const visibleText = async (page: Page, pattern: RegExp) => {
  const element = page.getByText(pattern).first();
  await expect(element).toBeVisible();
  return (await element.textContent())!;
};
const keyNumber = async (page: Page) => {
  const count = page.getByRole('heading', {level: 2, name: /^\d+ needs? you today$/});
  await expect(count).toBeVisible();
  return Number.parseInt((await count.textContent())!, 10);
};
/** The quiet line at the foot of the hero: "Most severe first. 1 in review. 5 handled this week." */
const heroFoot = (page: Page) => visibleText(page, /^Most severe first\./);

test('ADV-E1 AC4: after snoozing the top critical notice, the Overview still counts it (snoozed counted separately)', async ({page, request}) => {
  await page.goto('/');
  const before = await keyNumber(page);
  const queueText = await page.getByRole('list', {name: 'Needs you today'}).innerText();
  console.log('ADV-E1 before:', before, '| queue:', queueText.replace(/\n+/g, ' / '));

  // The top item, snoozed through the API (the Notices screen's own tests cover its Snooze form).
  const top = todayRows(page).filter({has: page.getByRole('link', {name: 'Review notice'})}).first();
  const href = (await top.getByRole('link', {name: 'Review notice'}).getAttribute('href'))!;
  const matchId = new URLSearchParams(href.split('?')[1]).get('notice')!;
  const snoozed = await request.post(`/api/notice-matches/${matchId}/status`, {
    headers: {...API, 'idempotency-key': randomUUID()},
    data: {status: 'snoozed', snoozedUntil: '2099-01-01', note: 'adversarial'},
  });
  expect(snoozed.ok(), await snoozed.text()).toBe(true);

  await page.goto('/');
  const after = await keyNumber(page);
  const body = await page.locator('body').innerText();
  console.log('ADV-E1 after:', after, '| "snooz" on Overview:', /snooz/i.test(body));
  expect(after, 'the snoozed item no longer needs you today').toBe(before - 1);
  expect(body, 'AC4: snoozed items are counted separately on the Overview').toMatch(/\d+\s+snoozed/i);
  await expect(page.getByRole('link', {name: /^\d+ snoozed$/})).toHaveAttribute('href', '/notices?status=snoozed');
});

test('ADV-E2 Journey A verification: acknowledge the top item, return, and the counts change', async ({page, request}) => {
  await page.goto('/');
  const before = await heroFoot(page);
  const {row, matchId} = await firstNewReviewRow(page);
  await row.getByRole('link', {name: 'Review notice'}).click();
  await markReviewing(page, request, matchId);
  // Browser Back, the way a user "returns to Overview".
  const trail: string[] = [page.url()];
  for (let i = 0; i < 6 && new URL(page.url()).pathname !== '/'; i += 1) {
    await page.goBack();
    await page.waitForLoadState('networkidle');
    trail.push(page.url());
  }
  console.log('ADV-E2 back trail:', trail.join(' -> '));
  await expect(page.getByRole('heading', {level: 1, name: 'Overview'})).toBeVisible();
  // In review still needs you today (the urgent total stays); the in-review count moves (spec Journey A step 4).
  const after = await heroFoot(page);
  console.log('ADV-E2 counts before:', before, '| after acknowledge:', after);
  expect(after, 'issue #47 verification: "acknowledge it, return, and see the count change"').not.toBe(before);
});

test('ADV-E3 recent activity names the application that was archived', async ({page, request}) => {
  const {apps} = await (await request.get('/api/apps', {headers: API})).json();
  const target = apps.find((app: {name: string}) => app.name === 'Room Booker');
  const archived = await request.post(`/api/apps/${target.id}/archive`, {headers: {...API, 'idempotency-key': randomUUID()}});
  expect(archived.ok()).toBe(true);

  await page.goto('/');
  const activity = page.getByRole('heading', {level: 2, name: 'Recently'}).locator('xpath=..');
  const text = await activity.innerText();
  console.log('ADV-E3 activity:', text.replace(/\n+/g, ' / '));
  expect(text, 'the archive event should say which app').toContain('Room Booker');
});
