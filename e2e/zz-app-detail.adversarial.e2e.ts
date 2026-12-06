import {randomUUID} from 'node:crypto';
import {expect, test, type APIRequestContext, type Locator, type Page} from '@playwright/test';
import {expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/**
 * Adversarial review of [29] Application detail, kept as regression tests. Every test
 * starts with all matches New, no owner. Runs late (zz-) because it archives seeded data.
 */

const API = {authorization: `Bearer ${process.env.APP_REGISTER_API_KEY}`};
const SHOTS = process.env.ADV_SHOTS_DIR ?? 'e2e-artifacts/screenshots';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

type Match = {id: string; status: string; assignee: {id: string} | null; title: string; app: {id: string; name: string}};

async function allMatches(request: APIRequestContext): Promise<Match[]> {
  const response = await request.get('/api/notices?state=all', {headers: API});
  const {notices} = (await response.json()) as {notices: {title: string; matches: Omit<Match, 'title'>[]}[]};
  return notices.flatMap((notice) => notice.matches.map((match) => ({...match, title: notice.title})));
}

async function post(request: APIRequestContext, path: string, data?: unknown) {
  const response = await request.post(path, {headers: {...API, 'idempotency-key': randomUUID()}, data});
  expect(response.status(), `${path} ${await response.text()}`).toBeLessThan(300);
  return response.json();
}

async function resetMatches(request: APIRequestContext) {
  for (const match of await allMatches(request)) {
    if (match.status !== 'new') await post(request, `/api/notice-matches/${match.id}/status`, {status: 'new'});
    if (match.assignee) await post(request, `/api/notice-matches/${match.id}/assign`, {assigneeId: null});
  }
}

async function appId(request: APIRequestContext, name: string): Promise<string> {
  const {apps} = (await (await request.get('/api/apps', {headers: API})).json()) as {apps: {id: string; name: string}[]};
  const app = apps.find((row) => row.name === name);
  if (!app) throw new Error(`no active app named ${name}`);
  return app.id;
}

/** [71][77] The score has its own card beside Business context (counts lead the hero); this reads that card. */
const hero = (page: Page) => page.getByRole('heading', {level: 2, name: 'Health score'}).locator('xpath=ancestor::*[contains(@class, "astryx-card")][1]');
/** [77][119] The hero card, "Open notices", with the notices as rows on its right. */
const attention = (page: Page) => page.getByRole('heading', {level: 2, name: /^Open notices/}).locator('xpath=ancestor::*[contains(@class, "astryx-card")][1]');
/** [77] The breadcrumb's "Applications", which replaced the "All applications" link and keeps the list as it was left. */
const backToList = (page: Page) => page.getByRole('navigation', {name: 'Breadcrumb'}).getByRole('link', {name: 'Applications'});

test.beforeEach(async ({request}) => resetMatches(request));
test.afterAll(async ({request}) => resetMatches(request));

test('ADV-E1 AC6: the tabs follow the WAI-ARIA tabs pattern (tab → aria-controls → tabpanel)', async ({page, request}) => {
  await page.goto(`/applications/${await appId(request, 'Northwind Portal')}`);
  // [77] No Overview tab: Dependencies opens first.
  const selected = page.getByRole('tab', {name: /^Dependencies/, selected: true});
  await expect(selected).toBeVisible();
  const controls = await selected.getAttribute('aria-controls');
  const panels = await page.getByRole('tabpanel').count();
  console.log('ADV-E1 aria-controls:', controls, '| tabpanel count:', panels);
  expect.soft(controls, 'selected tab has aria-controls').not.toBeNull();
  expect.soft(panels, 'one role=tabpanel element for the open tab').toBe(1);
});

test('ADV-E2 AC6: arrow keys, Home and End move between tabs; Enter opens one and puts it in the URL', async ({page, request}) => {
  await page.goto(`/applications/${await appId(request, 'Northwind Portal')}`);
  // [77] Dependencies is the first tab now; Hosting follows it.
  await page.getByRole('tab', {name: /^Dependencies/}).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', {name: /^Hosting/})).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('tab', {name: /^Hosting/, selected: true})).toBeVisible();
  await expect(page).toHaveURL(/tab=hosting/);
  await page.keyboard.press('End');
  await expect(page.getByRole('tab', {name: 'Activity'})).toBeFocused();
  await page.keyboard.press('Home');
  await expect(page.getByRole('tab', {name: /^Dependencies/})).toBeFocused();
});

test('ADV-E3 AC6: at 360 px Business context and the Health score stack and nothing overflows its card', async ({page, request}) => {
  const id = await appId(request, 'Northwind Portal');
  await page.setViewportSize({width: 1280, height: 900});
  await page.goto(`/applications/${id}`);
  await page.screenshot({path: `${SHOTS}/adv29-detail-1280.png`, fullPage: true});
  await page.setViewportSize({width: 360, height: 780});
  await page.waitForLoadState('networkidle');
  await page.screenshot({path: `${SHOTS}/adv29-detail-360.png`, fullPage: true});
  await expectNoHorizontalScroll(page);

  // [77] The cards side by side at 1280 px are Business context and the Health score (the "Current status" card is gone).
  const box = async (locator: Locator) => (await locator.boundingBox())!;
  const about = await box(page.getByRole('heading', {level: 2, name: 'Business context'}).locator('xpath=ancestor::*[contains(@class, "astryx-card")][1]'));
  const score = await box(hero(page));
  const needs = await box(attention(page));
  const review = await box(attention(page).getByRole('link', {name: 'Review notice'}).first());
  const scoreLabel = await box(page.getByRole('heading', {level: 2, name: 'Health score'}));
  const layout = {
    aboutLeft: Math.round(about.x),
    scoreLeft: Math.round(score.x),
    scoreTop: Math.round(score.y),
    aboutBottom: Math.round(about.y + about.height),
    needsWidth: Math.round(needs.width),
    reviewRight: Math.round(review.x + review.width),
    needsRight: Math.round(needs.x + needs.width),
    scoreLabelRight: Math.round(scoreLabel.x + scoreLabel.width),
  };
  console.log('ADV-E3 360px layout:', JSON.stringify(layout));
  expect.soft(layout.scoreLeft, '"Health score" sits below "Business context", not beside it').toBe(layout.aboutLeft);
  expect.soft(layout.scoreTop, '"Health score" comes after "Business context"').toBeGreaterThanOrEqual(layout.aboutBottom);
  expect.soft(layout.needsWidth, '"Open notices" uses the phone width').toBeGreaterThan(280);
  expect.soft(layout.reviewRight, '"Review notice" stays inside its card').toBeLessThanOrEqual(layout.needsRight);
  expect.soft(layout.scoreLabelRight, 'the health score is on screen, not clipped past the right edge').toBeLessThanOrEqual(360);
  await expectNoAxeViolations(page);
});

test('ADV-E4 Verification: open a notice from "Open notices", then Back returns to the application', async ({page}) => {
  await page.goto('/applications');
  await page.getByRole('link', {name: 'Northwind Portal'}).first().click();
  await expect(page.getByRole('heading', {level: 1, name: 'Northwind Portal'})).toBeVisible();
  const detailUrl = page.url();
  await page.getByRole('link', {name: 'Review notice'}).first().click();
  // [77] On a wide screen the notice opens in a panel beside the Notices list, not in a modal drawer.
  await expect(page.getByRole('region', {name: 'Selected notice'})).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', {level: 1, name: 'Northwind Portal'})).toBeVisible();
  expect(page.url()).toBe(detailUrl);
  await expect(page.getByRole('tab', {name: /^Dependencies/, selected: true})).toBeVisible();
});

test('ADV-E5 acting on a notice, then Back: "Open notices" shows the new status, not the old one', async ({page}) => {
  await page.goto('/applications');
  await page.getByRole('link', {name: 'Northwind Portal'}).first().click();
  // [77] A row's meta line ("GHSA-… · OSV · found 20 min ago") says "Reviewing" once someone is on it; the title names the row.
  const review = attention(page).getByRole('link', {name: 'Review notice'}).first();
  const titleId = (await review.getAttribute('aria-describedby'))!;
  const title = (await page.locator(`[id="${titleId}"]`).textContent())!.trim();
  const meta = () => attention(page).getByText(title, {exact: true}).last().locator('xpath=following-sibling::*[last()]');
  await expect(meta()).not.toContainText('Reviewing');
  await review.click();
  // [77] On a wide screen the notice opens in a panel beside the Notices list, not in a modal drawer.
  const drawer = page.getByRole('region', {name: 'Selected notice'});
  await expect(drawer.getByRole('heading', {level: 2, name: title})).toBeVisible();
  await drawer.getByRole('button', {name: 'Mark reviewing'}).click();
  await expect(drawer.getByText(/ · Reviewing · /)).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', {level: 1, name: 'Northwind Portal'})).toBeVisible();
  const after = await meta().textContent();
  console.log('ADV-E5', title, '→ after Back:', after);
  expect(after).toMatch(/· Reviewing$/);
});

test('ADV-E6 AC4: the open tab is restored on Back after leaving the page', async ({page}) => {
  await page.goto('/applications');
  await page.getByRole('link', {name: 'Northwind Portal'}).first().click();
  await page.getByRole('tab', {name: 'Activity'}).click();
  await expect(page).toHaveURL(/tab=activity/);
  await backToList(page).click();
  await expect(page.getByRole('heading', {level: 1, name: 'Applications'})).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/tab=activity/);
  await expect(page.getByRole('tab', {name: 'Activity', selected: true})).toBeVisible();
  await expect(page.getByRole('heading', {level: 2, name: 'Activity'})).toBeVisible();
  await expectNoAxeViolations(page);
});

test('ADV-E7 AC4: Back after switching tabs on the page (record where it lands)', async ({page}) => {
  await page.goto('/applications');
  await page.getByRole('link', {name: 'Northwind Portal'}).first().click();
  await expect(page.getByRole('heading', {level: 1, name: 'Northwind Portal'})).toBeVisible();
  await page.getByRole('tab', {name: /^Dependencies/}).click();
  await expect(page).toHaveURL(/tab=dependencies/);
  await page.getByRole('tab', {name: /^Hosting/}).click();
  await expect(page).toHaveURL(/tab=hosting/);
  await page.goBack();
  await page.waitForLoadState('networkidle');
  console.log('ADV-E7 Back after two tab switches lands on:', new URL(page.url()).pathname + new URL(page.url()).search);
  await expect(page.getByRole('heading', {level: 1})).toBeVisible();
});

test('ADV-E8 AC1: the header shows coverage beside the score, and does not claim hosting for an app with no hosting', async ({page, request}) => {
  await page.goto(`/applications/${await appId(request, 'Fleet Tracker')}`);
  // [77] What the score is based on is under "How the score works" (the "Current status" card is gone).
  await hero(page).getByRole('button', {name: 'How the score works'}).click();
  const text = (await hero(page).innerText()).replace(/\n+/g, ' / ');
  console.log('ADV-E8 Fleet Tracker score card:', text);
  expect.soft(text, 'AC1: "score plus coverage"').toMatch(/coverage|\d of \d/i);
  expect.soft(text, 'Fleet Tracker records no hosting, so the score is not based on hosting').not.toContain('dependencies and hosting');
});

test('ADV-E9 Activity: no person ids or emails; a snooze says until when', async ({page, request}) => {
  const id = await appId(request, 'Northwind Portal');
  const matches = (await allMatches(request)).filter((match) => match.app.id === id);
  const {people} = (await (await request.get('/api/people', {headers: API})).json()) as {people: {id: string; email: string; status: string}[]};
  const person = people.find((row) => row.status === 'active')!;
  await post(request, `/api/notice-matches/${matches[0].id}/assign`, {assigneeId: person.id});
  await post(request, `/api/notice-matches/${matches.at(-1)!.id}/status`, {status: 'snoozed', snoozedUntil: '2099-01-01', note: 'Waiting for the vendor fix'});
  await page.goto(`/applications/${id}?tab=activity`);
  const panel = page.getByRole('heading', {level: 2, name: 'Activity'}).locator('xpath=ancestor::*[3]');
  const text = await panel.innerText();
  console.log('ADV-E9 Activity:', text.replace(/\n+/g, ' / ').slice(0, 600));
  expect(text, 'no person or record ids').not.toMatch(UUID);
  expect(text, 'no emails').not.toContain(person.email);
  expect.soft(text, 'a snooze in the history says until when').toMatch(/2099/);
  await expectNoAxeViolations(page);
});

test('ADV-E10 AC4: an unknown or repeated tab in the URL falls back safely', async ({page, request}) => {
  const id = await appId(request, 'Northwind Portal');
  await page.goto(`/applications/${id}?tab=../../settings`);
  await expect(page.getByRole('tab', {name: /^Dependencies/, selected: true})).toBeVisible();
  await page.goto(`/applications/${id}?tab=activity&tab=hosting`);
  await expect(page.getByRole('tab', {name: 'Activity', selected: true})).toBeVisible();
  await page.goto(`/applications/${id}?tab=licence`);
  await expect(page.getByRole('tab', {name: 'Licences', selected: true})).toBeVisible();
  await expectNoAxeViolations(page);
});

test('ADV-E11 AC5: "How the score works" toggles all deductions and says it is expanded; copy fits the count', async ({page, request}) => {
  await page.goto(`/applications/${await appId(request, 'Northwind Portal')}`);
  // [77] "Contributing findings" (what lowers it) shows the top three as label and points (no "pts"); the toggle opens the full breakdown.
  const card = hero(page);
  const toggle = card.getByRole('button', {name: 'How the score works'});
  const summary = card.getByText(/^−\d+$/);
  const remainder = card.getByText(/^\d+ more deductions?$/);
  await expect(remainder, 'Northwind has more than three deductions: the rest are said to be hidden').toBeVisible();
  await expect(summary, 'the top three, then one line for the rest').toHaveCount(4);
  console.log('ADV-E11 aria-expanded before:', await toggle.getAttribute('aria-expanded'));
  expect.soft(await toggle.getAttribute('aria-expanded'), 'a show-more toggle exposes its state').toBe('false');
  await toggle.click();
  expect.soft(await toggle.getAttribute('aria-expanded')).toBe('true');
  const all = await card.getByText(/^−\d+ pts$/).count();
  console.log('ADV-E11 Northwind deductions in full:', all);
  expect(all, 'every deduction once the breakdown is open').toBeGreaterThan(3);
  await toggle.click();
  await expect(card.getByText(/^−\d+ pts$/)).toHaveCount(0);

  const lost = (await summary.allTextContents()).reduce((total, text) => total + Number(text.replace(/\D/g, '')), 0);
  const score = Number((await card.getByText(/^\d+$/).first().textContent())!.trim());
  console.log('ADV-E11 "What lowers it": 100 −', lost, 'vs', score);
  expect.soft(100 - lost === score || (await remainder.count()) > 0, 'the summary reads as a ledger: 100 − shown = score, or says the rest are hidden').toBe(true);

  await page.goto(`/applications/${await appId(request, 'Fleet Tracker')}`);
  const shown = await hero(page).getByText(/^−\d+$/).count();
  console.log('ADV-E11 Fleet Tracker deductions:', shown);
  if (shown < 3) {
    await expect(hero(page).getByText(/more deduction/), 'with fewer than three deductions nothing is said to be hidden').toHaveCount(0);
  }
});

test('ADV-E12 AC6: long names and values do not overflow at 360 px', async ({page, request}) => {
  const {people} = (await (await request.get('/api/people', {headers: API})).json()) as {people: {id: string; status: string}[]};
  const owner = people.find((row) => row.status === 'active')!;
  const name = `Customer-Onboarding-Identity-Verification-Gateway-${randomUUID().slice(0, 8)}`;
  const created = await post(request, '/api/apps', {
    name,
    kind: 'in_house',
    criticality: 'high',
    environments: ['production', 'staging', 'development', 'other'],
    ownerId: owner.id,
    backupOwnerId: null,
    category: null,
    vendor: null,
    description: null,
    renewalDate: null,
    noticeDeadline: null,
    billingCycle: null,
    costCents: null,
    runtimeLocation: 'Kubernetes-cluster-prod-weu-01.internal.corp.example.test/namespaces/customer-onboarding',
    dataAndKeys: 'Passport scans; identity provider client secret',
    whatBreaksIfStopped: 'New customers cannot sign up',
    repositoryUrl: 'https://git.example.test/platform/customer-onboarding-identity-verification-gateway-service',
  });
  await page.setViewportSize({width: 360, height: 780});
  await page.goto(`/applications/${created.app.id}`);
  await expect(page.getByRole('heading', {level: 1, name})).toBeVisible();
  await page.screenshot({path: `${SHOTS}/adv29-long-360.png`, fullPage: true});
  const overflowing = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('h1, a, p, span')]
      .filter((el) => !el.closest('[role=tablist]'))
      .filter((el) => el.getBoundingClientRect().right > document.documentElement.clientWidth + 1 && el.getBoundingClientRect().width > 0)
      .map((el) => `${el.tagName} "${el.textContent?.trim().slice(0, 40)}" right=${Math.round(el.getBoundingClientRect().right)}`),
  );
  console.log('ADV-E12 elements past the 360 px edge:', overflowing);
  await expectNoHorizontalScroll(page);
  expect(overflowing, 'nothing is cut off past the right edge').toEqual([]);
});

test('ADV-E13 archived application: read-only, Activity shows the archive, Open notices does not send you to the inbox', async ({page, request}) => {
  const id = await appId(request, 'Fleet Tracker');
  const before = (await allMatches(request)).filter((match) => match.app.id === id).length;
  await post(request, `/api/apps/${id}/archive`);
  await page.goto(`/applications/${id}`);
  await expect(page.getByText('Archived', {exact: true})).toBeVisible();
  // [77] Archive sits in the "More actions" menu and Edit is "Edit details": neither shows for an archived app.
  await expect(page.getByRole('button', {name: 'More actions'})).toHaveCount(0);
  await expect(page.getByRole('button', {name: 'Unarchive'}).first()).toBeVisible();
  await expect(page.getByRole('link', {name: 'Edit details'})).toHaveCount(0);
  const needs = await attention(page).innerText();
  const inbox = (await allMatches(request)).filter((match) => match.app.id === id).length;
  console.log('ADV-E13 matches before archive:', before, '| in inbox after:', inbox, '| Open notices:', needs.replace(/\n+/g, ' / '));
  await page.getByRole('tab', {name: 'Activity'}).click();
  await expect(page.getByText(/archived Fleet Tracker/)).toBeVisible();
  await expectNoAxeViolations(page);
  expect.soft(inbox === 0 ? needs : '', 'the inbox hides archived apps, so do not point there').not.toContain('are in the Notices inbox');
});
