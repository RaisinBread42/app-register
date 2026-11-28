import {mkdirSync, writeFileSync} from 'node:fs';
import {dirname} from 'node:path';
import {request} from '@playwright/test';
import {E2E} from './e2e-config';

/**
 * [37] Before the suites: the first Admin is created through first-run setup (with the run's
 * UI_PASSWORD), exactly as a new install would be, or signs in if it already exists. Every test
 * then starts signed in as that Admin through the saved session cookie.
 */
export default async function globalSetup(): Promise<void> {
  const api = await request.newContext({baseURL: E2E.baseUrl});
  const {isNeeded} = (await (await api.get('/api/setup')).json()) as {isNeeded: boolean};
  const response = isNeeded
    ? await api.post('/api/setup', {data: {setupPassword: E2E.uiPassword, name: E2E.adminName, email: E2E.adminEmail, password: E2E.adminPassword}})
    : await api.post('/api/sessions', {data: {email: E2E.adminEmail, password: E2E.adminPassword}});
  if (!response.ok()) {
    throw new Error(`e2e sign-in failed: ${response.status()} ${await response.text()}`);
  }
  const {token, expiresAt} = (await response.json()) as {token: string; expiresAt: string};
  const {hostname} = new URL(E2E.baseUrl);
  const state = {
    cookies: [{name: E2E.sessionCookie, value: token, domain: hostname, path: '/', expires: Math.floor(new Date(expiresAt).getTime() / 1000), httpOnly: true, secure: false, sameSite: 'Lax' as const}],
    origins: [],
  };
  mkdirSync(dirname(E2E.adminState), {recursive: true});
  writeFileSync(E2E.adminState, JSON.stringify(state));
  await api.dispose();
}
