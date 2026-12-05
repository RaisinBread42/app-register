import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {ENV, MEMBER_ROLE} from '@/lib/constants';
import {newId} from '@/lib/db/ids';
import {memberships, users, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {userActor} from './actor';
import {signInWithCognito, type CognitoSignInInput} from './cognito-sign-in';
import {authenticateSession} from './sessions';
import {TEST_COGNITO, fakeCognito, idClaims, signedToken, type FakeCognito} from './test/fake-cognito';
import {createFirstAdmin} from './users';
import {inviteMember, listMyWorkspaces} from './workspaces';

/**
 * [111] Sign-up: someone signed in with AWS Cognito who is in no workspace starts their own, against a fake Cognito.
 * Someone invited goes straight in (AC2); a bad name costs no sign-in; no email is ever logged in full. Fictional
 * people and example.test addresses only.
 */

const NOW = new Date('2026-12-05T10:00:00Z');
const VERIFIER = 'a-pkce-verifier-of-enough-length-0123456789';
const NONCE = 'the-nonce-this-browser-sent';
const MORGAN = {sub: 'cognito-sub-morgan', email: 'morgan@example.test', nonce: NONCE};
const QUINN = {sub: 'cognito-sub-quinn', email: 'quinn@example.test', nonce: NONCE};

let t: TestDb;
let cognito: FakeCognito;
let contosoId: string;

beforeEach(async () => {
  t = await createTestDb();
  cognito = fakeCognito();
  ({workspaceId: contosoId} = await createFirstAdmin(t.db, {setupPassword: 'setup', name: 'Morgan Admin', email: MORGAN.email, password: 'a long enough password'}, 'setup'));
  await t.db.update(workspaces).set({name: 'Contoso'}).where(eq(workspaces.id, contosoId));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** Cognito hands out a code for this person; App Register finishes the sign-in, from a fictional address. */
function signInAs(person: {sub: string; email: string; nonce: string}, extra: Partial<CognitoSignInInput> = {}) {
  const code = `code-${newId()}`;
  cognito.issue(code, VERIFIER, signedToken(idClaims(person, NOW)));
  return signInWithCognito(t.db, TEST_COGNITO, {code, codeVerifier: VERIFIER, nonce: NONCE, ...extra}, cognito.fetch, NOW, '198.51.100.10');
}

const workspaceCount = async () => (await t.db.select({id: workspaces.id}).from(workspaces)).length;
const userIdOf = async (email: string) => (await t.db.select({id: users.id}).from(users).where(eq(users.email, email)))[0].id;

describe('[111] sign-up: a new person starts their own free workspace', () => {
  it('AC2: someone invited goes straight into that workspace as today, and none is made for them even when they named one', async () => {
    vi.stubEnv(ENV.authProvider, 'cognito');
    const morganId = await userIdOf(MORGAN.email);
    await inviteMember(t.db, contosoId, {email: QUINN.email, role: MEMBER_ROLE.member}, userActor('Morgan Admin', morganId), NOW);
    const before = await workspaceCount();

    const straightIn = await signInAs(QUINN);
    const named = await signInAs(QUINN, {workspaceName: 'Quinn Consulting'});

    expect(straightIn.workspace).toEqual({id: contosoId, name: 'Contoso'});
    expect(named.workspace.id).toBe(contosoId);
    expect(await workspaceCount()).toBe(before);
    expect(await listMyWorkspaces(t.db, await userIdOf(QUINN.email))).toEqual([{id: contosoId, name: 'Contoso', role: MEMBER_ROLE.member}]);
  });

  it('a blank, multi-line or too long name is refused before the code is used, so signing in again with a good name still works', async () => {
    const code = `code-${newId()}`;
    cognito.issue(code, VERIFIER, signedToken(idClaims(QUINN, NOW)));
    const tryName = (workspaceName: unknown) => signInWithCognito(t.db, TEST_COGNITO, {code, codeVerifier: VERIFIER, nonce: NONCE, workspaceName}, cognito.fetch, NOW, '198.51.100.11');

    for (const bad of ['   ', 'Northwind\nTraders', 'N'.repeat(81), 42]) {
      await expect(tryName(bad)).rejects.toMatchObject({name: 'ValidationError'});
    }
    expect(cognito.requests).toEqual([]);
    const started = await tryName('Northwind Traders');
    expect(started.workspace.name).toBe('Northwind Traders');
    expect((await authenticateSession(t.db, started.token, NOW))?.role).toBe(MEMBER_ROLE.admin);
  });

  it('security: starting a workspace never logs the email in full, nor the address', async () => {
    const logged: unknown[] = [];
    for (const level of ['info', 'warn', 'error', 'log'] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void logged.push(args));
    }

    await expect(signInAs(QUINN)).rejects.toMatchObject({code: 'no-workspace'});
    await signInAs(QUINN, {workspaceName: 'Quinn Consulting'});

    const text = JSON.stringify(logged);
    expect(logged.length).toBeGreaterThan(0);
    expect(text).not.toContain(QUINN.email);
    expect(text).not.toContain('quinn@');
    expect(text).not.toContain('198.51.100.10');
    expect(await t.db.select().from(memberships).where(eq(memberships.userId, await userIdOf(QUINN.email)))).toHaveLength(1);
  });
});
