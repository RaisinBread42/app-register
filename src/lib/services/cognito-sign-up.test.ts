import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {ENV, MEMBER_ROLE, type MemberRole} from '@/lib/constants';
import {newId} from '@/lib/db/ids';
import {memberships, users, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {userActor} from './actor';
import {signInWithCognito, type CognitoSignInInput} from './cognito-sign-in';
import {authenticateSession} from './sessions';
import {TEST_COGNITO, fakeCognito, idClaims, signedToken, type FakeCognito} from './test/fake-cognito';
import {createFirstAdmin} from './users';
import {acceptInvitation, inviteMember, listMyWorkspaces, revokeInvitation} from './workspaces';

/**
 * [111] Sign-up: someone signed in with AWS Cognito who is in no workspace starts their own, against a fake Cognito.
 * Someone invited is offered the invitation and joins it with a click, never by signing in alone (AC2); a bad name or
 * invitation costs no sign-in; no email is ever logged in full. Fictional people and example.test addresses only.
 */

const NOW = new Date('2026-12-05T10:00:00Z');
const VERIFIER = 'a-pkce-verifier-of-enough-length-0123456789';
const NONCE = 'the-nonce-this-browser-sent';
const MORGAN = {sub: 'cognito-sub-morgan', email: 'morgan@example.test', nonce: NONCE};
const QUINN = {sub: 'cognito-sub-quinn', email: 'quinn@example.test', nonce: NONCE};
const RILEY = {sub: 'cognito-sub-riley', email: 'riley@example.test', nonce: NONCE};

let t: TestDb;
let cognito: FakeCognito;
let contosoId: string;

beforeEach(async () => {
  t = await createTestDb();
  // Invitations need Cognito sign-in ([81]), as this sign-in is.
  vi.stubEnv(ENV.authProvider, 'cognito');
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
/** Morgan, Contoso's Admin, invites this email. */
const invite = async (email: string, role: MemberRole = MEMBER_ROLE.member) =>
  inviteMember(t.db, contosoId, {email, role}, userActor('Morgan Admin', await userIdOf(MORGAN.email)), NOW);

describe('[111] sign-up: a new person starts their own free workspace', () => {
  it('AC2: someone invited is offered the invitation, not put in by signing in, and joins it with one click: no workspace is made for them', async () => {
    const invitationId = await invite(QUINN.email);
    const before = await workspaceCount();

    // Signing in alone joins nothing: the answer offers the invitation (and Create your workspace).
    await expect(signInAs(QUINN)).rejects.toMatchObject({code: 'no-workspace', invitations: [{id: invitationId, workspaceName: 'Contoso', role: MEMBER_ROLE.member}]});
    expect(await listMyWorkspaces(t.db, await userIdOf(QUINN.email))).toEqual([]);

    // Join: the invitation rides the next sign-in.
    const joined = await signInAs(QUINN, {invitationId});

    expect(joined.workspace).toEqual({id: contosoId, name: 'Contoso'});
    expect((await authenticateSession(t.db, joined.token, NOW))?.role).toBe(MEMBER_ROLE.member);
    expect(await listMyWorkspaces(t.db, await userIdOf(QUINN.email))).toEqual([{id: contosoId, name: 'Contoso', role: MEMBER_ROLE.member}]);
    expect(await workspaceCount()).toBe(before);
  });

  it('a blank, multi-line (any line break or separator) or too long name, or a malformed invitation, is refused before the code is used', async () => {
    const code = `code-${newId()}`;
    cognito.issue(code, VERIFIER, signedToken(idClaims(QUINN, NOW)));
    const tryWith = (extra: Partial<CognitoSignInInput>) =>
      signInWithCognito(t.db, TEST_COGNITO, {code, codeVerifier: VERIFIER, nonce: NONCE, ...extra}, cognito.fetch, NOW, '198.51.100.11');

    for (const bad of ['   ', 'Northwind\nTraders', 'Northwind\tTraders', 'Northwind\u2028Traders', 'Northwind\u2029Traders', 'N'.repeat(81), 42]) {
      await expect(tryWith({workspaceName: bad})).rejects.toMatchObject({name: 'ValidationError'});
    }
    for (const bad of ['not-an-id', 42]) {
      await expect(tryWith({invitationId: bad})).rejects.toMatchObject({name: 'ValidationError'});
    }
    expect(cognito.requests).toEqual([]);
    const started = await tryWith({workspaceName: 'Northwind Traders'});
    expect(started.workspace.name).toBe('Northwind Traders');
    expect((await authenticateSession(t.db, started.token, NOW))?.role).toBe(MEMBER_ROLE.admin);
  });

  it('security: an invitation for another email, or a used or revoked one, is never joined at sign-in: refused in words, and the account is kept', async () => {
    const forQuinn = await invite(QUINN.email);
    const used = await invite(RILEY.email, MEMBER_ROLE.admin);
    const revoked = await inviteMember(t.db, contosoId, {email: 'sam@example.test', role: MEMBER_ROLE.admin}, userActor('Morgan Admin', await userIdOf(MORGAN.email)), NOW);
    await revokeInvitation(t.db, contosoId, revoked, userActor('Morgan Admin', await userIdOf(MORGAN.email)), NOW);
    await expect(signInAs(RILEY)).rejects.toMatchObject({code: 'no-workspace'});
    await acceptInvitation(t.db, await userIdOf(RILEY.email), used, NOW);
    const before = await t.db.select().from(memberships);

    // Riley uses Quinn's invitation, a revoked one, and their own one again (used): each is the same refusal.
    for (const invitationId of [forQuinn, revoked, used, newId()]) {
      await expect(signInAs(RILEY, {invitationId})).rejects.toMatchObject({name: 'SignInRefusedError', code: 'invitation-closed'});
    }
    // Quinn's first sign-in, with a revoked invitation: refused, but the new account is kept, and Quinn's own still works.
    await expect(signInAs(QUINN, {invitationId: revoked})).rejects.toMatchObject({code: 'invitation-closed'});
    expect(await userIdOf(QUINN.email)).toEqual(expect.any(String));
    expect(await t.db.select().from(memberships)).toEqual(before);
    expect((await signInAs(QUINN, {invitationId: forQuinn})).workspace.id).toBe(contosoId);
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
