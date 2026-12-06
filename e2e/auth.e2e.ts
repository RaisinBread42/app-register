import {randomUUID} from 'node:crypto';
import {expect, test, type Browser, type Page} from '@playwright/test';
import {E2E} from './e2e-config';
import {captureAtAllWidths, expectNoAxeViolations} from './helpers';

/**
 * [37] Signing in with one's own account, Admin and Member roles, and signing out. Each test
 * that signs in or out uses a fresh browser (no shared session), so the run's Admin session
 * that every other suite uses is never ended here.
 */

const signedOut = {cookies: [], origins: []};

async function freshPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({storageState: signedOut});
  return context.newPage();
}

async function signIn(page: Page, email: string, password: string) {
  await page.getByRole('textbox', {name: /^Email/}).fill(email);
  await page.getByRole('textbox', {name: /^Password/}).fill(password);
  await page.getByRole('button', {name: 'Sign in'}).click();
}

test('a page opened without a session asks to sign in, refuses a wrong password without saying which part was wrong, then returns to the page', async ({browser}) => {
  const page = await freshPage(browser);
  await page.goto('/notices?status=open');
  await expect(page).toHaveURL(/\/sign-in\?next=/);
  await expect(page.getByRole('heading', {name: 'Sign in'})).toBeVisible();
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'sign-in');

  await signIn(page, E2E.adminEmail, 'not-the-password-at-all');
  await expect(page.getByText(/Email or password is wrong/)).toBeVisible();
  await signIn(page, E2E.adminEmail, E2E.adminPassword);
  await expect(page).toHaveURL(/\/notices\?status=open$/);
  await expect(page.getByRole('heading', {name: 'Notices', level: 1})).toBeVisible();
  await page.context().close();
});

test('first-run setup is closed once an Admin exists: it sends you to sign in', async ({browser}) => {
  const page = await freshPage(browser);
  await page.goto('/setup');
  await expect(page).toHaveURL(/\/sign-in/);
  await page.context().close();
});

test('an Admin adds a Member in Settings › Users; the Member signs in and sees only the Settings a Member may use', async ({page, browser}) => {
  const tag = randomUUID().slice(0, 6);
  const email = `riley.${tag}@example.test`;
  const password = `starting-${tag}-password`;
  await page.goto('/settings?section=users');
  await expect(page.getByRole('table', {name: 'Users'})).toContainText(E2E.adminEmail);
  await page.getByRole('button', {name: '+ Add user'}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: /^Name/}).fill(`Riley Member ${tag}`);
  await dialog.getByRole('textbox', {name: /^Email/}).fill(email);
  await dialog.getByRole('textbox', {name: /^Starting password/}).fill(password);
  await expectNoAxeViolations(page);
  await dialog.getByRole('button', {name: 'Add user'}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('table', {name: 'Users'})).toContainText(email);
  await captureAtAllWidths(page, 'settings-users');

  const member = await freshPage(browser);
  await member.goto('/settings');
  await signIn(member, email, password);
  await expect(member.getByRole('navigation').first().getByRole('link', {name: 'People', exact: true})).toBeVisible();
  await expect(member.getByRole('navigation').first().getByRole('link', {name: 'API keys', exact: true})).toHaveCount(0);
  await expect(member.getByRole('navigation').first().getByRole('link', {name: 'Users', exact: true})).toHaveCount(0);
  await member.goto('/settings?section=api-keys');
  // The server refused the Admin-only section: the page it rendered is the Member's first.
  await expect(member.getByRole('heading', {level: 1, name: 'Sources and syncing'})).toBeVisible();
  await expect(member.getByRole('navigation').first().getByRole('link', {name: 'Sources and syncing', exact: true})).toHaveAttribute('aria-current', 'page');
  await expect(member.getByText(`Riley Member ${tag} · Member`)).toBeVisible();
  await member.context().close();
});

test('signing out ends the session at once: the next page asks to sign in again', async ({browser}) => {
  const page = await freshPage(browser);
  await page.goto('/');
  await signIn(page, E2E.adminEmail, E2E.adminPassword);
  await expect(page.getByRole('heading', {level: 1}).first()).toBeVisible();
  await page.getByRole('button', {name: E2E.adminName}).click();
  await page.getByRole('menuitem', {name: 'Sign out'}).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await page.goto('/applications');
  await expect(page).toHaveURL(/\/sign-in/);
  await page.context().close();
});
