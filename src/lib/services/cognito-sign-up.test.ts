import {and, eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {AUDIT_ACTION, AUDIT_SUBJECT, AUTH_PROVIDER, ENV, MEMBER_ROLE, type MemberRole} from '@/lib/constants';
import {newId} from '@/lib/db/ids';
import {auditEvents, memberships, users, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {userActor} from './actor';
import {signInWithCognito, type CognitoSignInInput} from './cognito-sign-in';
import {authenticateSession} from './sessions';
import {TEST_COGNITO, fakeCognito, idClaims, signedToken, type FakeCognito} from './test/fake-cognito';
import {addUser, createFirstAdmin, removeUser} from './users';
import {acceptInvitation, createWorkspace, inviteMember, listMyWorkspaces, revokeInvitation} from './workspaces';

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
const personOf = async (email: string) => (await t.db.select({id: users.id, name: users.name}).from(users).where(eq(users.email, email)))[0];
/** The person's `user.signed_up` events: where each is, and the fields a sign-up records. */
const signUpsOf = async (userId: string) =>
  (await t.db.select().from(auditEvents).where(and(eq(auditEvents.action, AUDIT_ACTION.userSignedUp), eq(auditEvents.subjectId, userId)))).map(
    ({workspaceId, actor, actorUserId, actorKeyId, subjectKind, fromValue, toValue}) => ({workspaceId, actor, actorUserId, actorKeyId, subjectKind, fromValue, toValue}),
  );
/** A sign-up as [82] records it: by the person, about the person, with Cognito. */
const signUpIn = (workspaceId: string, person: {id: string; name: string}) => ({
  workspaceId,
  actor: person.name,
  actorUserId: person.id,
  actorKeyId: null,
  subjectKind: AUDIT_SUBJECT.user,
  fromValue: null,
  toValue: AUTH_PROVIDER.cognito,
});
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

  it("an invited newcomer's Join records user.signed_up once, in the joined workspace", async () => {
    const invitationId = await invite(QUINN.email);
    await expect(signInAs(QUINN)).rejects.toMatchObject({code: 'no-workspace'});
    const quinn = await personOf(QUINN.email);
    expect(await signUpsOf(quinn.id)).toEqual([]);

    await signInAs(QUINN, {invitationId});
    await signInAs(QUINN);

    expect(await signUpsOf(quinn.id)).toEqual([signUpIn(contosoId, quinn)]);
  });

  it("a newcomer's own workspace, started in a second sign-in, records user.signed_up once, in it", async () => {
    await expect(signInAs(QUINN)).rejects.toMatchObject({code: 'no-workspace'});
    const own = await signInAs(QUINN, {workspaceName: 'Quinn Consulting'});
    const quinn = await personOf(QUINN.email);
    await createWorkspace(t.db, quinn.id, 'Quinn Labs', null, NOW);
    await signInAs(QUINN);

    expect(await signUpsOf(quinn.id)).toEqual([signUpIn(own.workspace.id, quinn)]);
  });

  it('a sign-up is recorded once per person (R1-2): leaving every workspace and starting another records no second one', async () => {
    const invitationId = await invite(QUINN.email);
    await expect(signInAs(QUINN)).rejects.toMatchObject({code: 'no-workspace'});
    await signInAs(QUINN, {invitationId});
    const quinn = await personOf(QUINN.email);
    await removeUser(t.db, contosoId, quinn.id, userActor('Morgan Admin', await userIdOf(MORGAN.email)), NOW);

    const own = await signInAs(QUINN, {workspaceName: 'Quinn Ltd'});

    expect(own.workspace.name).toBe('Quinn Ltd');
    expect(await signUpsOf(quinn.id)).toEqual([signUpIn(contosoId, quinn)]);
  });

  it('an account an Admin added, later linked by Cognito, never records user.signed_up (R1-3): it did not sign itself up', async () => {
    const morgan = userActor('Morgan Admin', await userIdOf(MORGAN.email));
    const rileyId = await addUser(t.db, contosoId, {name: 'Riley Added', email: RILEY.email, password: 'a long enough password', role: MEMBER_ROLE.member}, morgan);
    await removeUser(t.db, contosoId, rileyId, morgan, NOW);
    const invitationId = await invite(RILEY.email);

    const own = await signInAs(RILEY, {workspaceName: 'Riley Ltd'});
    await signInAs(RILEY, {invitationId});

    expect(own.workspace.name).toBe('Riley Ltd');
    expect(await listMyWorkspaces(t.db, rileyId)).toHaveLength(2);
    expect(await signUpsOf(rileyId)).toEqual([]);
  });

  it('someone who already had a workspace records no user.signed_up when joining another', async () => {
    await expect(signInAs(QUINN)).rejects.toMatchObject({code: 'no-workspace'});
    const own = await signInAs(QUINN, {workspaceName: 'Quinn Consulting'});
    const quinn = await personOf(QUINN.email);
    // Morgan, already in Contoso, signs in with Cognito (verifying the email), then joins Quinn's from the switcher.
    const invitationId = await inviteMember(t.db, own.workspace.id, {email: MORGAN.email, role: MEMBER_ROLE.member}, userActor(quinn.name, quinn.id), NOW);
    await signInAs(MORGAN);
    const morgan = await personOf(MORGAN.email);

    await acceptInvitation(t.db, morgan.id, invitationId, NOW);

    expect(await listMyWorkspaces(t.db, morgan.id)).toHaveLength(2);
    expect(await signUpsOf(morgan.id)).toEqual([]);
    expect(await signUpsOf(quinn.id)).toEqual([signUpIn(own.workspace.id, quinn)]);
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
