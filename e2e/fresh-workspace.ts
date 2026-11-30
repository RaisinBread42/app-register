import {randomBytes, randomUUID, scryptSync} from 'node:crypto';
import {expect, type Browser, type Page} from '@playwright/test';
import postgres from 'postgres';
import {E2E} from './e2e-config';

/**
 * A workspace of its own, with one Admin, made straight in the throwaway e2e database: for tests that need an empty
 * register or one they fill themselves, apart from the run's seeded workspace. Fictional data only.
 */

const PASSWORD = `fresh-${randomBytes(9).toString('hex')}`;

/** The same format as src/lib/services/passwords.ts: scrypt$N$r$p$salt$hash (e2e files do not import app code). */
function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const cost = {N: 16384, r: 8, p: 5};
  const key = scryptSync(password, salt, 64, cost);
  return ['scrypt', cost.N, cost.r, cost.p, salt.toString('base64'), key.toString('base64')].join('$');
}

/** A new workspace with one Admin; answers the Admin's email. */
export async function freshWorkspaceAdmin(): Promise<string> {
  const sql = postgres(process.env.DATABASE_URL!, {max: 1, onnotice: () => {}});
  const suffix = randomUUID().slice(0, 8);
  const email = `first.run.${suffix}@example.test`;
  try {
    const [workspace] = await sql`insert into workspaces (id, name, slug) values (gen_random_uuid(), ${`First Run ${suffix}`}, ${`first-run-${suffix}`}) returning id`;
    const [user] = await sql`insert into users (id, name, email, password_hash) values (gen_random_uuid(), 'Robin New', ${email}, ${hashPassword(PASSWORD)}) returning id`;
    await sql`insert into memberships (id, workspace_id, user_id, role) values (gen_random_uuid(), ${workspace.id}, ${user.id}, 'admin')`;
  } finally {
    await sql.end();
  }
  return email;
}

/** A browser page signed in as that Admin, and the session token for calling the API as them. */
export async function signedInSession(browser: Browser, email: string): Promise<{page: Page; token: string}> {
  const context = await browser.newContext({storageState: {cookies: [], origins: []}});
  const response = await context.request.post('/api/sessions', {data: {email, password: PASSWORD}});
  expect(response.ok()).toBe(true);
  const {token} = (await response.json()) as {token: string};
  await context.addCookies([{name: E2E.sessionCookie, value: token, domain: new URL(E2E.baseUrl).hostname, path: '/', httpOnly: true, sameSite: 'Lax'}]);
  return {page: await context.newPage(), token};
}

export async function signedInPage(browser: Browser, email: string): Promise<Page> {
  return (await signedInSession(browser, email)).page;
}
