import {expect, type APIRequestContext, type Locator, type Page} from '@playwright/test';

/** [77] Locators and steps the Overview's e2e tests share. Fictional data only. */

const API = {authorization: `Bearer ${process.env.APP_REGISTER_API_KEY}`};

/** The rows of what needs you today (the hero's queue). */
export const todayRows = (page: Page): Locator => page.getByRole('list', {name: 'Needs you today'}).getByRole('listitem');

/** The first row of what needs you today that is still new: the row, the match its "Review notice" opens, and its notice's title. */
export async function firstNewReviewRow(page: Page): Promise<{row: Locator; matchId: string; title: string}> {
  const row = todayRows(page)
    .filter({has: page.getByRole('link', {name: 'Review notice'})})
    .filter({hasNotText: '· Reviewing'})
    .first();
  const action = row.getByRole('link', {name: 'Review notice'});
  const href = (await action.getAttribute('href'))!;
  // The action is described by its row's title line, "Title · Application".
  const titleLine = await page.locator(`[id="${await action.getAttribute('aria-describedby')}"]`).innerText();
  return {row, matchId: new URLSearchParams(href.split('?')[1]).get('notice')!, title: titleLine.split(' · ')[0]};
}

/** Clicks "Mark reviewing" on the open notice (beside the list or in its drawer) and waits until the API says so. */
export async function markReviewing(page: Page, request: APIRequestContext, matchId: string): Promise<void> {
  await page.getByRole('button', {name: 'Mark reviewing'}).first().click();
  await expect
    .poll(async () => {
      const {notices} = (await (await request.get('/api/notices', {headers: API})).json()) as {notices: {matches: {id: string; status: string}[]}[]};
      return notices.flatMap((notice) => notice.matches).find((match) => match.id === matchId)?.status;
    })
    .toBe('reviewing');
}
