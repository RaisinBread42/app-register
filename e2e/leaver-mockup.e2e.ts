import {randomUUID} from 'node:crypto';
import {expect, test, type APIRequestContext, type Page} from '@playwright/test';
import {freshWorkspaceAdmin, signedInSession} from './fresh-workspace';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/**
 * [79] The leaver checklist end to end, in a workspace of its own: access recorded on an application (through the API
 * and by hand), the person marked as left from their page, Governance asking for a decision, then every item handed
 * over or marked removed, one row at a time and all at once, until the checklist says it is complete. Fictional data only.
 */

async function post(request: APIRequestContext, token: string, url: string, data: unknown) {
  const response = await request.post(url, {headers: {authorization: `Bearer ${token}`, 'idempotency-key': randomUUID()}, data});
  expect(response.ok(), url).toBe(true);
  return response.json();
}

async function pick(page: Page, dialogName: string, field: RegExp, option: string) {
  const dialog = page.getByRole('dialog', {name: dialogName});
  await dialog.getByRole('button', {name: field}).click();
  await page.getByRole('option', {name: option}).click();
  return dialog;
}

test('an Admin records access, starts the leaver checklist and works it to complete, with progress at each step', async ({browser}) => {
  const {page, token} = await signedInSession(browser, await freshWorkspaceAdmin());
  const request = page.request;
  await page.setViewportSize({width: 1280, height: 900});
  const person = async (name: string, email: string) => (await post(request, token, '/api/people', {name, email})).person.id as string;
  const lee = await person('Lee Leaver', 'lee.leaver@example.test');
  const avery = await person('Avery Owner', 'avery.owner@example.test');
  await person('Blake Backup', 'blake.backup@example.test');
  const app = async (name: string, ownerId: string, backupOwnerId: string) => (await post(request, token, '/api/apps', {name, kind: 'saas', ownerId, backupOwnerId})).app.id as string;
  const portal = await app('Harbour Portal', lee, avery);
  await app('Tide Ledger', avery, lee);
  await post(request, token, `/api/apps/${portal}/access`, {personId: lee, note: 'Contributor on rg-portal in Azure'});

  // AC2: by hand on the application, someone not in People yet is added.
  await page.goto(`/applications/${portal}?tab=access`);
  await page.getByRole('tab', {name: /People with access/}).click();
  await page.getByRole('button', {name: 'Add person'}).click();
  const add = await pick(page, 'Add a person with access', /^Person/, 'Someone not in People yet');
  await add.getByLabel('Name').fill('Casey Contractor');
  await add.getByLabel('Work email').fill('casey.contractor@example.test');
  await add.getByLabel('Note (optional)').fill('Member of the Cloudflare account');
  await add.getByRole('button', {name: 'Add person'}).click();
  const table = page.getByRole('table', {name: 'People with access to this application'});
  await expect(table.getByRole('row').filter({hasText: 'Casey Contractor'})).toContainText('By hand, by Robin New');
  await expect(table.getByRole('row').filter({hasText: 'Lee Leaver'})).toContainText('Contributor on rg-portal in Azure');
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'leaver-app-access');

  // AC1 and AC3: the person's page, reached from Settings › People, starts the checklist.
  await page.goto('/settings?section=people');
  await page.getByRole('link', {name: 'Lee Leaver'}).click();
  await expect(page.getByRole('heading', {level: 1, name: 'Lee Leaver'})).toBeVisible();
  await page.getByRole('button', {name: 'Start leaver checklist'}).click();
  await page.getByRole('dialog', {name: 'Start the leaver checklist for Lee Leaver'}).getByRole('button', {name: 'Mark as left'}).click();
  await expect(page.getByText('0 of 3 done', {exact: true})).toBeVisible();
  await expectNoAxeViolations(page);
  await expectNoHorizontalScroll(page);
  await captureAtAllWidths(page, 'leaver-checklist-start');

  // AC6: Governance asks for a decision about someone who left with access.
  await page.goto('/governance');
  await expect(page.getByRole('link', {name: 'Lee Leaver', exact: true})).toBeVisible();
  await page.getByRole('link', {name: 'Open leaver checklist'}).first().click();
  await expect(page.getByRole('heading', {level: 1, name: 'Lee Leaver'})).toBeVisible();

  // One row at a time: hand Harbour Portal to Blake.
  const roles = page.getByRole('table', {name: 'Applications they own or back up'});
  await roles.getByRole('row').filter({hasText: 'Harbour Portal'}).getByRole('button', {name: 'Hand over'}).click();
  await (await pick(page, 'Hand over Harbour Portal', /^To/, 'Blake Backup')).getByRole('button', {name: 'Hand over'}).click();
  await expect(page.getByText('1 of 3 done', {exact: true})).toBeVisible();

  // AC4: the access is marked removed with the reason "Leaving".
  await page.getByRole('table', {name: 'Access to remove'}).getByRole('button', {name: 'Mark removed'}).click();
  await expect(page.getByText('2 of 3 done', {exact: true})).toBeVisible();

  // All at once to one person: what is left (backing up Tide Ledger) goes to Blake.
  await page.getByRole('button', {name: 'Hand all over to one person'}).click();
  await (await pick(page, 'Hand everything Lee Leaver holds to one person', /^To/, 'Blake Backup')).getByRole('button', {name: 'Hand over'}).click();
  await expect(page.getByText('Leaver checklist complete')).toBeVisible();
  await expect(page.getByText('All 3 items are handed over or marked removed.')).toBeVisible();
  await captureAtAllWidths(page, 'leaver-checklist-done');

  // The removed access stays in the application's history.
  await page.goto(`/applications/${portal}?tab=access`);
  await page.getByRole('switch', {name: /Show access removed/}).click();
  await expect(page.getByRole('table', {name: 'Access removed from this application'}).getByRole('row').filter({hasText: 'Lee Leaver'})).toContainText('Leaving');
});
