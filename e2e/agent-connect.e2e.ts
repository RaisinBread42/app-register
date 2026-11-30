import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect, test} from '@playwright/test';
import {E2E} from './e2e-config';
import {captureAtAllWidths, expectNoAxeViolations} from './helpers';

/**
 * [59] Connecting an AI agent: the guide downloads from Applications, the agent's link opens the approval page, and
 * approving hands the agent a session that acts as the user until it is disconnected. The agent's calls are made
 * from the test runner, as an agent would make them. Fictional data only.
 */

const ORIGIN = new URL(E2E.baseUrl).origin;
const signedOut = {cookies: [], origins: []};

async function askToConnect(agentName: string) {
  const response = await fetch(`${ORIGIN}/api/agent-connections`, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({agentName})});
  expect(response.status).toBe(201);
  return (await response.json()).request as {userCode: string; approveUrl: string; pollToken: string};
}

async function pickUp(pollToken: string) {
  const response = await fetch(`${ORIGIN}/api/agent-connections/token`, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({pollToken})});
  return (await response.json()) as {status: string; token?: string};
}

const appsAs = async (token: string) => (await fetch(`${ORIGIN}/api/apps`, {headers: {authorization: `Bearer ${token}`}})).status;

test('AC1: AI agent guide (with a tooltip that says what it is) downloads a Markdown guide with this address; approving the agent\'s code gives it a session until the user disconnects it', async ({page}) => {
  await page.goto('/applications');
  // [77] A quiet link-style action named as in the mockup; it is still a button, since it downloads a file.
  const button = page.getByRole('button', {name: 'AI agent guide', exact: true});
  // A hover that lands before the page has hydrated opens nothing; each try moves away and hovers again.
  await expect(async () => {
    await page.mouse.move(0, 0);
    await button.hover();
    await expect(page.getByRole('tooltip')).toContainText('Markdown (.md) file to give your AI agent', {timeout: 2000});
  }).toPass({timeout: 15_000});
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  expect(download.suggestedFilename()).toBe('app-register-agent-guide.md');
  const path = `${E2E.artifactsDir}/app-register-agent-guide.md`;
  await download.saveAs(path);
  const guide = readFileSync(path, 'utf8');
  expect(guide).toContain('# App Register: a guide for AI agents');
  expect(guide).toContain(`GET ${ORIGIN}/api/openapi.json`);
  expect(guide).toContain(`POST ${ORIGIN}/api/agent-connections`);

  const agentName = `E2E agent ${randomUUID().slice(0, 6)}`;
  const request = await askToConnect(agentName);
  expect(new URL(request.approveUrl).origin).toBe(ORIGIN);
  const approvalPage = await page.goto(request.approveUrl);
  expect(approvalPage?.headers()['x-frame-options']).toBe('DENY');
  expect(approvalPage?.headers()['content-security-policy']).toBe("frame-ancestors 'none'");
  await expect(page.getByRole('heading', {name: `${agentName} asks to connect`})).toBeVisible();
  await expect(page.getByText(request.userCode, {exact: true})).toBeVisible();
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'connect-agent');
  expect(await pickUp(request.pollToken)).toEqual({status: 'pending'});

  await page.getByRole('button', {name: 'Approve'}).click();
  await expect(page.getByText(`${agentName} is connected`)).toBeVisible();
  const picked = await pickUp(request.pollToken);
  expect(picked.status).toBe('approved');
  expect(await appsAs(picked.token!)).toBe(200);
  expect(await pickUp(request.pollToken)).toEqual({status: 'delivered'});

  await page.goto('/settings?section=ai-agents');
  const row = page.getByRole('table', {name: 'AI agents'}).getByRole('row').filter({hasText: agentName});
  await expect(row).toContainText(E2E.adminName);
  await expectNoAxeViolations(page);
  await row.getByRole('button', {name: 'Disconnect'}).click();
  await page.getByRole('alertdialog').getByRole('button', {name: 'Disconnect'}).click();
  await expect(row).toHaveCount(0);
  expect(await appsAs(picked.token!)).toBe(401);
});

test('the agent\'s link, opened signed out, asks to sign in and comes back to the code; Deny gives the agent nothing', async ({browser}) => {
  const request = await askToConnect('E2E denied agent');
  const context = await browser.newContext({storageState: signedOut});
  const page = await context.newPage();
  await page.goto(request.approveUrl);
  await expect(page).toHaveURL(/\/sign-in\?next=/);
  await page.getByRole('textbox', {name: /^Email/}).fill(E2E.adminEmail);
  await page.getByRole('textbox', {name: /^Password/}).fill(E2E.adminPassword);
  await page.getByRole('button', {name: 'Sign in'}).click();
  await expect(page.getByText(request.userCode, {exact: true})).toBeVisible();
  await page.getByRole('button', {name: 'Deny'}).click();
  await expect(page.getByText('The agent gets no access')).toBeVisible();
  expect(await pickUp(request.pollToken)).toEqual({status: 'denied'});
  await context.close();
});
