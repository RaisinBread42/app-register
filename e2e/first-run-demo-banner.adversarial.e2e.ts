import {randomBytes, randomUUID, scryptSync} from 'node:crypto';
import {expect, test, type Browser, type BrowserContext} from '@playwright/test';
import postgres from 'postgres';
import {E2E} from './e2e-config';

/**
 * ADV38-8 AC3 ("labelled Demo everywhere it appears"): a second person who already has the register open when an
 * Admin loads demo data. The Demo banner lives in the (register) layout, which Next.js does not render again on a
 * side-nav (client) navigation, so the demo applications may show without it. Makes its own fresh workspace with an
 * Admin and a Member straight in the throwaway e2e database, like first-run.e2e.ts. Fictional data only.
 * Written by the adversarial tester and NOT run by it: the coder runs it.
 */

const PASSWORD = `adv38-${randomBytes(9).toString('hex')}`;

function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const cost = {N: 16384, r: 8, p: 5};
  const key = scryptSync(password, salt, 64, cost);
  return ['scrypt', cost.N, cost.r, cost.p, salt.toString('base64'), key.toString('base64')].join('$');
}

async function freshWorkspace(): Promise<{admin: string; member: string}> {
  const sql = postgres(process.env.DATABASE_URL!, {max: 1, onnotice: () => {}});
  const suffix = randomUUID().slice(0, 8);
  const admin = `adv38.admin.${suffix}@example.test`;
  const member = `adv38.member.${suffix}@example.test`;
  try {
    const [workspace] = await sql`insert into workspaces (id, name, slug) values (gen_random_uuid(), ${`ADV38 ${suffix}`}, ${`adv38-${suffix}`}) returning id`;
    for (const [email, name, role] of [[admin, 'Robin Admin', 'admin'], [member, 'Riley Member', 'member']]) {
      const [user] = await sql`insert into users (id, name, email, password_hash) values (gen_random_uuid(), ${name}, ${email}, ${hashPassword(PASSWORD)}) returning id`;
      await sql`insert into memberships (id, workspace_id, user_id, role) values (gen_random_uuid(), ${workspace.id}, ${user.id}, ${role})`;
    }
  } finally {
    await sql.end();
  }
  return {admin, member};
}

async function signedIn(browser: Browser, email: string): Promise<{context: BrowserContext; token: string}> {
  const context = await browser.newContext({storageState: {cookies: [], origins: []}});
  const response = await context.request.post('/api/sessions', {data: {email, password: PASSWORD}});
  expect(response.ok()).toBe(true);
  const {token} = (await response.json()) as {token: string};
  await context.addCookies([{name: E2E.sessionCookie, value: token, domain: new URL(E2E.baseUrl).hostname, path: '/', httpOnly: true, sameSite: 'Lax'}]);
  return {context, token};
}

test('ADV38-8 AC3: a Member who already has the register open sees the Demo banner next to the demo applications', async ({browser}) => {
  test.setTimeout(120_000);
  const {admin, member} = await freshWorkspace();
  const adminSession = await signedIn(browser, admin);
  const memberSession = await signedIn(browser, member);

  const memberPage = await memberSession.context.newPage();
  await memberPage.goto('/');
  await expect(memberPage.getByText(/keeps every application your company buys or builds in one place/)).toBeVisible();

  // The Admin loads demo data from somewhere else (another browser, or the API).
  const loaded = await adminSession.context.request.post('/api/demo-data', {headers: {Authorization: `Bearer ${adminSession.token}`}});
  expect(loaded.ok()).toBe(true);

  // The Member moves on with the side nav, as anyone would: a client navigation, not a reload.
  await memberPage.getByRole('link', {name: 'Applications'}).first().click();
  await expect(memberPage.getByRole('link', {name: 'Ledgerline'}).first()).toBeVisible({timeout: 30_000});
  await expect(memberPage.getByText('Demo data', {exact: true}), 'demo applications are on screen, so the Demo banner must be too').toBeVisible();

  // And the other way: once the Admin removes it, the banner must not stay over what is now the real workspace.
  const removed = await adminSession.context.request.delete('/api/demo-data', {headers: {Authorization: `Bearer ${adminSession.token}`}});
  expect(removed.ok()).toBe(true);
  await memberPage.getByRole('link', {name: 'Notices'}).first().click();
  await expect(memberPage.getByText('No applications yet, so nothing is watched').first()).toBeVisible({timeout: 30_000});
  await expect(memberPage.getByText('Demo data', {exact: true})).toHaveCount(0);

  await adminSession.context.close();
  await memberSession.context.close();
});
