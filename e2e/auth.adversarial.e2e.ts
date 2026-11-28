import {expect, test} from '@playwright/test';
import {E2E} from './e2e-config';

/** [37] Adversarial review, kept as regression tests: the sign-in page in a production build, and a `next` the browser would turn into another host. */

const signedOut = {cookies: [], origins: []};

test('AC1: the sign-in page renders in a production build', async ({browser}) => {
  const context = await browser.newContext({storageState: signedOut});
  const page = await context.newPage();
  const response = await page.goto('/sign-in');
  expect(response?.status(), 'GET /sign-in').toBe(200);
  await expect(page.getByRole('heading', {name: 'Sign in'})).toBeVisible();
  await context.close();
});

test('sign-in with next=/%09/evil.example stays on this site', async ({browser}) => {
  const context = await browser.newContext({storageState: signedOut});
  const page = await context.newPage();
  const offSite: string[] = [];
  await context.route((url) => url.hostname === 'evil.example', async (route) => {
    offSite.push(route.request().url());
    await route.fulfill({status: 200, contentType: 'text/html', body: '<title>Evil</title><h1>Not App Register</h1>'});
  });

  await page.goto('/sign-in?next=/%09/evil.example');
  await page.getByRole('textbox', {name: /^Email/}).fill(E2E.adminEmail);
  await page.getByRole('textbox', {name: /^Password/}).fill(E2E.adminPassword);
  await page.getByRole('button', {name: 'Sign in'}).click();
  await page.waitForURL((url) => url.pathname !== '/sign-in');

  // safeNextPath's contract: only a path on this site, never another host.
  expect(offSite, `browser was sent to ${offSite.join(', ')}; now at ${page.url()}`).toEqual([]);
  expect(new URL(page.url()).host).toBe(new URL(E2E.baseUrl).host);
  await context.close();
});
