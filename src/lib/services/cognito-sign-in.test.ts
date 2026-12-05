import {createHmac} from 'node:crypto';
import {and, eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {AUDIT_ACTION, EXTERNAL_SIGN_IN_PASSWORD_HASH, MEMBER_ROLE} from '@/lib/constants';
import {newId} from '@/lib/db/ids';
import {auditEvents, memberships, users, userSessions, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from './actor';
import {signInWithCognito} from './cognito-sign-in';
import {authenticateSession, signIn} from './sessions';
import {FORGER_KEY, TEST_COGNITO, TEST_ISSUER, fakeCognito, idClaims, signedToken, unsignedToken, type Claims, type FakeCognito} from './test/fake-cognito';
import {addUser, createFirstAdmin} from './users';

const invitations = vi.hoisted(() => ({accept: vi.fn<(...args: unknown[]) => Promise<string[]>>()}));
vi.mock('./workspaces', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./workspaces')>()),
  acceptPendingInvitations: invitations.accept,
}));

/**
 * [82] Signing in with AWS Cognito, against a fake Cognito (token endpoint and JWKS, a test RSA key): the callback's
 * checks (AC2), who the person is (AC3), and the forged and wrong tokens it must refuse. Fictional people only.
 */

const NOW = new Date('2026-12-01T10:00:00Z');
const VERIFIER = 'a-pkce-verifier-of-enough-length-0123456789';
const NONCE = 'the-nonce-this-browser-sent';
const PASSWORD = 'a long enough password';
const MORGAN = {sub: 'cognito-sub-morgan', email: 'morgan@example.test', nonce: NONCE};
const NEWCOMER = {sub: 'cognito-sub-quinn', email: 'quinn@example.test', nonce: NONCE};

let t: TestDb;
let cognito: FakeCognito;
let workspaceId: string;

beforeEach(async () => {
  t = await createTestDb();
  cognito = fakeCognito();
  invitations.accept.mockReset();
  invitations.accept.mockImplementation(async () => []);
  ({workspaceId} = await createFirstAdmin(t.db, {setupPassword: 'setup', name: 'Morgan Admin', email: MORGAN.email, password: PASSWORD}, 'setup'));
});

/** Cognito hands out `code` for a token with these claims; App Register then finishes the sign-in. */
function signInWith(claims: Claims, options: {token?: string; verifier?: string; nonce?: string} = {}) {
  const code = `code-${newId()}`;
  cognito.issue(code, VERIFIER, options.token ?? signedToken(claims));
  return signInWithCognito(t.db, TEST_COGNITO, {code, codeVerifier: options.verifier ?? VERIFIER, nonce: options.nonce ?? NONCE}, cognito.fetch, NOW);
}

const userByEmail = async (email: string) => (await t.db.select().from(users).where(eq(users.email, email)))[0];

describe('[82] signing in with AWS Cognito', () => {
  it('AC2: the callback exchanges the code with its PKCE verifier, verifies the ID token and starts an App Register session', async () => {
    const started = await signInWith(idClaims(MORGAN, NOW));

    expect(started.workspace).toEqual({id: workspaceId, name: expect.any(String)});
    const session = await authenticateSession(t.db, started.token, NOW);
    expect(session).toMatchObject({workspaceId, userId: (await userByEmail(MORGAN.email)).id, role: MEMBER_ROLE.admin});
    const exchange = cognito.requests.find((request) => request.url.endsWith('/oauth2/token'));
    expect(new URLSearchParams(exchange?.body ?? '').get('code_verifier')).toBe(VERIFIER);
  });

  it('AC3: matched by Cognito subject, else an existing user is linked by verified email and keeps their workspace (an audit event), else a new user', async () => {
    const before = await userByEmail(MORGAN.email);

    const linked = await signInWith(idClaims(MORGAN, NOW));
    const bySubject = await signInWith(idClaims({...MORGAN, email: 'morgan.new@example.test'}, NOW));
    const newcomer = signInWith(idClaims(NEWCOMER, NOW));
    await expect(newcomer).rejects.toMatchObject({code: 'no-workspace'});

    // Matched by subject, the same user now has Cognito's new verified email.
    const after = await userByEmail('morgan.new@example.test');
    expect(after.id).toBe(before.id);
    expect(after.authSubject).toBe(MORGAN.sub);
    expect(after.passwordHash).toBe(before.passwordHash);
    expect(linked.workspace?.id).toBe(workspaceId);
    expect((await authenticateSession(t.db, bySubject.token, NOW))?.userId).toBe(after.id);
    expect((await userByEmail(NEWCOMER.email)).authSubject).toBe(NEWCOMER.sub);
    const events = await t.db.select().from(auditEvents).where(and(eq(auditEvents.workspaceId, workspaceId), eq(auditEvents.action, AUDIT_ACTION.userSignInLinked)));
    expect(events).toEqual([expect.objectContaining({subjectId: after.id, actorUserId: after.id, toValue: 'cognito'})]);
  });

  it('someone new with no invitation gets an account with no usable password, but no session until they start a workspace ([111]) or are invited', async () => {
    await expect(signInWith(idClaims(NEWCOMER, NOW))).rejects.toMatchObject({
      name: 'SignInRefusedError',
      code: 'no-workspace',
      email: NEWCOMER.email,
      message: "You're signed in as quinn@example.test, but you're not in any workspace yet. Name a workspace to start your own, or ask an Admin to invite you.",
    });

    const quinn = await userByEmail(NEWCOMER.email);
    expect(quinn).toMatchObject({authSubject: NEWCOMER.sub, passwordHash: EXTERNAL_SIGN_IN_PASSWORD_HASH, name: 'quinn', emailVerifiedAt: NOW});
    expect(invitations.accept).toHaveBeenCalledWith(expect.anything(), quinn.id, NEWCOMER.email, NOW);
    expect(await t.db.select().from(memberships).where(eq(memberships.userId, quinn.id))).toEqual([]);
    expect(await t.db.select().from(userSessions).where(eq(userSessions.userId, quinn.id))).toEqual([]);
    // The marker is never a password: signing in with it as the password fails.
    await expect(signIn(t.db, {email: NEWCOMER.email, password: EXTERNAL_SIGN_IN_PASSWORD_HASH}, NOW)).rejects.toThrow(/wrong|no access/);
  });

  it('someone new whose invitation became a membership lands in that workspace, and their sign-up is an audit event there', async () => {
    invitations.accept.mockImplementation(async (...args: unknown[]) => {
      const [db, userId] = args as [TestDb['db'], string];
      await db.insert(memberships).values({id: newId(), workspaceId, userId, role: MEMBER_ROLE.member});
      return [workspaceId];
    });

    const started = await signInWith(idClaims(NEWCOMER, NOW));

    expect(started.workspace?.id).toBe(workspaceId);
    const quinn = await userByEmail(NEWCOMER.email);
    const events = await t.db.select().from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.userSignedUp));
    expect(events).toEqual([expect.objectContaining({workspaceId, subjectId: quinn.id})]);
    expect(await t.db.select().from(memberships).where(eq(memberships.userId, quinn.id))).toHaveLength(1);
  });

  it('links only on a verified email: an unverified one is refused and links nothing', async () => {
    await expect(signInWith(idClaims(MORGAN, NOW, {email_verified: false}))).rejects.toMatchObject({name: 'SignInRefusedError', code: 'unverified-email'});
    await expect(signInWith(idClaims(MORGAN, NOW, {email_verified: 'true'}))).rejects.toMatchObject({name: 'SignInRefusedError', code: 'unverified-email'});
    expect((await userByEmail(MORGAN.email)).authSubject).toBeNull();
  });

  it('never hands an account already linked to one Cognito user to another who now holds the same email', async () => {
    await signInWith(idClaims(MORGAN, NOW));

    await expect(signInWith(idClaims({...MORGAN, sub: 'cognito-sub-someone-else'}, NOW))).rejects.toMatchObject({
      code: 'linked-elsewhere',
      message: 'This account is linked to a different sign-in. Ask an Admin.',
    });
    expect((await userByEmail(MORGAN.email)).authSubject).toBe(MORGAN.sub);
  });

  it('a verified email change follows Cognito, unless another account has that email: then it stays, refused in words, as an audit event', async () => {
    await addUser(t.db, workspaceId, {name: 'Riley Member', email: 'riley@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    await signInWith(idClaims(MORGAN, NOW));

    await expect(signInWith(idClaims({...MORGAN, email: 'riley@example.test'}, NOW))).rejects.toMatchObject({code: 'email-taken'});
    expect((await userByEmail(MORGAN.email)).authSubject).toBe(MORGAN.sub);
    const refused = await t.db.select().from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.userEmailChangeRefused));
    expect(refused).toEqual([expect.objectContaining({workspaceId, note: null, fromValue: null})]);

    await signInWith(idClaims({...MORGAN, email: 'morgan.new@example.test'}, NOW));
    expect(await userByEmail('morgan.new@example.test')).toMatchObject({authSubject: MORGAN.sub, emailVerifiedAt: NOW});
  });

  it('a replaced user pool re-links by verified email (an audit event); another subject of the same pool is still refused', async () => {
    await signInWith(idClaims(MORGAN, NOW));
    await t.db.update(users).set({authIssuer: 'https://cognito-idp.eu-west-2.amazonaws.com/eu-west-2_OldPool'}).where(eq(users.email, MORGAN.email));

    await signInWith(idClaims({...MORGAN, sub: 'cognito-sub-morgan-new-pool'}, NOW));

    expect(await userByEmail(MORGAN.email)).toMatchObject({authSubject: 'cognito-sub-morgan-new-pool', authIssuer: TEST_ISSUER});
    const links = await t.db.select().from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.userSignInLinked));
    expect(links).toHaveLength(2);
    await expect(signInWith(idClaims({...MORGAN, sub: 'cognito-sub-third'}, NOW))).rejects.toMatchObject({code: 'linked-elsewhere'});
  });

  it('a user in two workspaces gets a link event in each and lands in the first', async () => {
    const other = newId();
    await t.db.insert(workspaces).values({id: other, name: 'Fabrikam', slug: 'fabrikam'});
    const morgan = await userByEmail(MORGAN.email);
    await t.db.insert(memberships).values({id: newId(), workspaceId: other, userId: morgan.id, role: MEMBER_ROLE.member});

    const started = await signInWith(idClaims(MORGAN, NOW));

    expect(started.workspace?.id).toBe(workspaceId);
    const events = await t.db.select().from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.userSignInLinked));
    expect(events.map((event) => event.workspaceId).sort()).toEqual([workspaceId, other].sort());
  });

  describe('refuses any ID token that fails a check, and starts no session', () => {
    const hs256 = (claims: Claims) => {
      const header = Buffer.from(JSON.stringify({alg: 'HS256', kid: 'test-key-1'})).toString('base64url');
      const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
      return `${header}.${payload}.${createHmac('sha256', 'guessed').update(`${header}.${payload}`).digest('base64url')}`;
    };
    const cases: [string, () => {claims: Claims; token?: string}][] = [
      ['a forged signature (signed with a key not in the JWKS)', () => ({claims: {}, token: signedToken(idClaims(MORGAN, NOW), {key: FORGER_KEY})})],
      ['alg none', () => ({claims: {}, token: unsignedToken(idClaims(MORGAN, NOW))})],
      ['alg HS256', () => ({claims: {}, token: hs256(idClaims(MORGAN, NOW))})],
      ['a kid not in the JWKS', () => ({claims: {}, token: signedToken(idClaims(MORGAN, NOW), {header: {kid: 'unknown-key'}})})],
      ['a wrong issuer', () => ({claims: idClaims(MORGAN, NOW, {iss: 'https://cognito-idp.eu-west-2.amazonaws.com/eu-west-2_OtherPool'})})],
      ['a wrong audience', () => ({claims: idClaims(MORGAN, NOW, {aud: 'another-client'})})],
      ['token_use access', () => ({claims: idClaims(MORGAN, NOW, {token_use: 'access'})})],
      ['an expired token', () => ({claims: idClaims(MORGAN, new Date(NOW.getTime() - 2 * 3_600_000))})],
      ['a token issued in the future', () => ({claims: idClaims(MORGAN, new Date(NOW.getTime() + 600_000))})],
      ['a wrong nonce', () => ({claims: idClaims({...MORGAN, nonce: 'another-browser'}, NOW)})],
      ['no nonce', () => ({claims: idClaims(MORGAN, NOW, {nonce: undefined})})],
    ];
    it.each(cases)('%s', async (_, make) => {
      const {claims, token} = make();
      await expect(signInWith(claims, {token})).rejects.toMatchObject({name: 'UnauthorizedError', message: 'Signing in with AWS Cognito did not work. Please try again.'});
      expect((await userByEmail(MORGAN.email)).authSubject).toBeNull();
    });

    it('a code redeemed with the wrong PKCE verifier', async () => {
      await expect(signInWith(idClaims(MORGAN, NOW), {verifier: 'not-the-verifier'})).rejects.toMatchObject({name: 'UnauthorizedError'});
    });
  });

  it('a second user added by an Admin in local mode is linked the same way (UAT keeps its users)', async () => {
    await addUser(t.db, workspaceId, {name: 'Riley Member', email: 'riley@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);

    const started = await signInWith(idClaims({sub: 'cognito-sub-riley', email: 'Riley@Example.test', nonce: NONCE}, NOW));

    expect(await authenticateSession(t.db, started.token, NOW)).toMatchObject({workspaceId, role: MEMBER_ROLE.member});
  });
});
