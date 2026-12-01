import {randomUUID} from 'node:crypto';
import {expect, test, type Page} from '@playwright/test';
import {freshWorkspaceAdmin, signedInPage} from './fresh-workspace';
import {expectNoAxeViolations} from './helpers';

/**
 * [81] Workspaces in the browser: create a second workspace from the top bar's switcher, land in it empty with the
 * first-run checklist, switch back (another open tab follows), and see that inviting needs Cognito sign-in. Uses a workspace of its
 * own, so the run's seeded workspace is untouched. Fictional names and example.test addresses only.
 */

/** The top bar's switcher: a button named after the current workspace. */
const switcher = (page: Page, name: string) => page.getByRole('button', {name, exact: true});

test('create a second workspace, land in it empty, switch back, then see that inviting needs Cognito sign-in', async ({browser}) => {
  test.setTimeout(120_000);
  const page = await signedInPage(browser, await freshWorkspaceAdmin());
  await page.goto('/');
  const first = (await page.getByRole('button', {name: /^First Run /}).first().textContent())?.trim() ?? '';
  expect(first).toMatch(/^First Run /);

  // Create: from the switcher, a name, then Create.
  await switcher(page, first).click();
  await page.getByRole('menuitem', {name: 'Create a workspace'}).click();
  await expect(page).toHaveURL(/\/workspaces\/new$/);
  await expectNoAxeViolations(page);
  const second = `Northwind ${randomUUID().slice(0, 6)}`;
  await page.getByRole('textbox', {name: 'Workspace name'}).fill(second);
  await page.getByRole('button', {name: 'Create'}).click();

  // Lands on the new workspace's Overview: its name in the top bar, empty, with the first-run checklist.
  await expect(page).toHaveURL(/\/$/);
  await expect(switcher(page, second)).toBeVisible();
  await expect(page.getByText('0 of 3 done')).toBeVisible();
  await page.goto('/applications');
  await expect(page.getByRole('button', {name: 'Import CSV'})).toBeVisible();

  // A second tab, still showing the new workspace, follows when the first switches back.
  const other = await page.context().newPage();
  await other.goto('/applications');
  await expect(switcher(other, second)).toBeVisible();

  // Switch back: the switcher lists both; the current one is marked.
  await switcher(page, second).click();
  await expect(page.getByRole('menuitem', {name: new RegExp(`^${second}`)})).toContainText('Current');
  await page.getByRole('menuitem', {name: first}).click();
  await expect(switcher(page, first)).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await expect(switcher(other, first)).toBeVisible({timeout: 15_000});

  // With password sign-in there are no invitations: an email typed here proves nothing. People are added in Settings › Users.
  await page.goto('/settings?section=workspace');
  await expect(page.getByText('Invitations need Cognito sign-in, which checks the email.')).toBeVisible();
  await expect(page.getByRole('button', {name: '+ Invite'})).toHaveCount(0);
  await expect(page.getByRole('heading', {name: 'No pending invitations'})).toBeVisible();
  await expectNoAxeViolations(page);
});
