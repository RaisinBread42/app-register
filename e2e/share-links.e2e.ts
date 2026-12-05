import {expect, test} from '@playwright/test';
import {E2E} from './e2e-config';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/**
 * [90] Public read-only share links: an Admin makes one in Settings › Sharing, a signed-out visitor opens the summary
 * (no email, owners as initials, noindex, the "Made with App Register" footer), and once revoked the same link reads
 * "This link is no longer available". Uses the run's seeded, fictional workspace.
 */

const API = {authorization: `Bearer ${process.env.APP_REGISTER_API_KEY}`};
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;

test('an Admin shares a read-only summary that opens signed out without personal data, then revokes it', async ({page, browser, request}) => {
  test.setTimeout(120_000);
  await page.goto('/settings?section=sharing');
  await page.getByRole('button', {name: 'Create share link'}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Create link'}).click();
  const url = (await page.getByText(/\/share\/[A-Za-z0-9_-]{43}$/).textContent())?.trim() ?? '';
  const path = new URL(url).pathname;
  await expect(page.getByRole('table', {name: 'Share links'}).getByRole('row')).not.toHaveCount(1);
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'settings-sharing');

  // AC2: a visitor with no session opens it.
  const visitor = await browser.newContext({storageState: {cookies: [], origins: []}});
  const shared = await visitor.newPage();
  const response = await shared.goto(path);
  expect(response?.headers()['cache-control']).toContain('no-store');
  await expect(shared).toHaveURL(new RegExp(`${path}$`));
  await expect(shared.getByText(new RegExp(`^Shared by ${E2E.adminName} · link expires \\d{1,2} \\w{3} \\d{4}$`))).toBeVisible();
  await expect(shared.getByText('Made with App Register')).toBeVisible();
  await expect(shared.getByRole('link', {name: 'Track your own apps free →'})).toBeVisible();
  await expect(shared.getByRole('heading', {name: 'Portfolio'})).toBeVisible();
  await expect(shared.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  const html = await shared.content();
  expect(html).not.toMatch(EMAIL);
  const people = ((await (await request.get('/api/people', {headers: API})).json()).people as {name: string}[]).map((person) => person.name);
  for (const name of people.filter((name) => name !== E2E.adminName)) {
    expect(html, name).not.toContain(name);
  }
  await expectNoAxeViolations(shared);
  await expectNoHorizontalScroll(shared);
  await captureAtAllWidths(shared, 'share');

  // AC4: revoke in Settings; AC3: the link then reads as gone.
  await page.reload();
  await page.getByRole('table', {name: 'Share links'}).getByRole('button', {name: 'Revoke'}).first().click();
  await expect(page.getByRole('heading', {name: 'No share links'})).toBeVisible();
  await shared.goto(path);
  await expect(shared.getByRole('heading', {name: 'This link is no longer available'})).toBeVisible();
  await shared.goto(`/share/${'A'.repeat(43)}`);
  await expect(shared.getByRole('heading', {name: 'This link is no longer available'})).toBeVisible();
  await captureAtAllWidths(shared, 'share-unavailable');
  await visitor.close();
});
