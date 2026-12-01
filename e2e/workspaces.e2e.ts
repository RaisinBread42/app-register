import {randomUUID} from 'node:crypto';
import {expect, test, type Page} from '@playwright/test';
import {freshWorkspaceAdmin, signedInPage} from './fresh-workspace';
import {expectNoAxeViolations} from './helpers';

/**
 * [81] Workspaces in the browser: create a second workspace from the top bar's switcher, land in it empty with the
 * first-run checklist, switch back, then invite someone by email and revoke the invitation. Uses a workspace of its
 * own, so the run's seeded workspace is untouched. Fictional names and example.test addresses only.
 */

/** The top bar's switcher: a button named after the current workspace. */
const switcher = (page: Page, name: string) => page.getByRole('button', {name, exact: true});

test('create a second workspace, land in it empty, switch back, then invite and revoke', async ({browser}) => {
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

  // Switch back: the switcher lists both; the current one is marked.
  await switcher(page, second).click();
  await expect(page.getByRole('menuitem', {name: new RegExp(`^${second}`)})).toContainText('Current');
  await page.getByRole('menuitem', {name: first}).click();
  await expect(switcher(page, first)).toBeVisible();
  await expect(page).toHaveURL(/\/$/);

  // Invite someone with no account yet, then revoke the invitation.
  await page.goto('/settings?section=workspace');
  const email = `sam.${randomUUID().slice(0, 6)}@example.test`;
  await page.getByRole('button', {name: '+ Invite'}).click();
  await page.getByRole('textbox', {name: 'Email'}).fill(email);
  await page.getByRole('dialog').getByRole('button', {name: 'Invite'}).click();
  const invitations = page.getByRole('table', {name: 'Pending invitations'});
  await expect(invitations.getByText(email)).toBeVisible();
  await expectNoAxeViolations(page);
  await invitations.getByRole('button', {name: 'Revoke'}).click();
  await expect(page.getByRole('heading', {name: 'No pending invitations'})).toBeVisible();
});
