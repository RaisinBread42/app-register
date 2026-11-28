import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {MEMBER_ROLE, SESSION_DAYS, SESSION_TOKEN_PREFIX, SIGN_IN_LOCK_MINUTES, SIGN_IN_MAX_FAILURES} from '@/lib/constants';
import {userSessions, users} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {authenticateSession, changePassword, endSession, signIn} from './sessions';
import {addUser, createFirstAdmin, removeUser} from './users';

/** [37] Signing in with one's own account: sessions that end, sign-out, and a lock after repeated wrong passwords. */

const SETUP = 'the-old-shared-ui-password';
const ADMIN = {name: 'Morgan Admin', email: 'Morgan.Admin@Example.test', password: 'correct horse battery'};
const NOW = new Date('2026-11-28T09:00:00Z');
const MINUTE = 60_000;

describe('sessions', () => {
  let t: TestDb;
  let workspaceId: string;

  beforeEach(async () => {
    t = await createTestDb();
    ({workspaceId} = await createFirstAdmin(t.db, {setupPassword: SETUP, ...ADMIN}, SETUP));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('AC1: a user signs in with their own email (any case) and password and gets a session token that ends after the session days; only its hash is stored', async () => {
    const session = await signIn(t.db, {email: 'morgan.admin@example.test', password: ADMIN.password}, NOW);
    expect(session.token.startsWith(SESSION_TOKEN_PREFIX)).toBe(true);
    expect(session.expiresAt.getTime() - NOW.getTime()).toBe(SESSION_DAYS * 86_400_000);
    expect(session).toMatchObject({user: {name: ADMIN.name, email: 'morgan.admin@example.test', role: MEMBER_ROLE.admin}, workspace: {id: workspaceId}});
    const [stored] = await t.db.select().from(userSessions);
    expect(stored.tokenHash).not.toContain(session.token);
    expect(await authenticateSession(t.db, session.token, NOW)).toMatchObject({workspaceId, userName: ADMIN.name, role: MEMBER_ROLE.admin});
    expect(await authenticateSession(t.db, session.token, session.expiresAt)).toBeNull();
  });

  it('AC1: signing out ends the session at once', async () => {
    const {token} = await signIn(t.db, {email: ADMIN.email, password: ADMIN.password}, NOW);
    await endSession(t.db, token, NOW);
    expect(await authenticateSession(t.db, token, NOW)).toBeNull();
  });

  it('a wrong password and an unknown email get the same answer; after repeated failures the account locks for a while, even for the right password', async () => {
    const wrong = signIn(t.db, {email: ADMIN.email, password: 'wrong password!!'}, NOW);
    const unknown = signIn(t.db, {email: 'nobody@example.test', password: ADMIN.password}, NOW);
    const [a, b] = await Promise.allSettled([wrong, unknown]);
    expect([a.status, b.status]).toEqual(['rejected', 'rejected']);
    expect((a as PromiseRejectedResult).reason.message).toBe((b as PromiseRejectedResult).reason.message);

    for (let i = 1; i < SIGN_IN_MAX_FAILURES; i++) {
      await expect(signIn(t.db, {email: ADMIN.email, password: 'wrong password!!'}, NOW)).rejects.toThrow();
    }
    await expect(signIn(t.db, {email: ADMIN.email, password: ADMIN.password}, NOW)).rejects.toThrow(/locked for a while/);
    const later = new Date(NOW.getTime() + (SIGN_IN_LOCK_MINUTES + 1) * MINUTE);
    await expect(signIn(t.db, {email: ADMIN.email, password: ADMIN.password}, later)).resolves.toMatchObject({user: {name: ADMIN.name}});
    const [row] = await t.db.select({failed: users.failedSignIns}).from(users);
    expect(row.failed).toBe(0);
  });

  it('failed sign-ins and a lock are logged with the user id only, never the email or name', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (let i = 0; i < SIGN_IN_MAX_FAILURES + 1; i++) {
      await expect(signIn(t.db, {email: ADMIN.email, password: 'wrong password!!'}, NOW)).rejects.toThrow();
    }
    await expect(signIn(t.db, {email: 'nobody@example.test', password: ADMIN.password}, NOW)).rejects.toThrow();
    const [admin] = await t.db.select({id: users.id}).from(users);

    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).not.toMatch(/morgan|nobody|example\.test/i);
    expect(warn.mock.calls.map(([message]) => message)).toContain('Account locked after repeated wrong passwords');
    expect(warn).toHaveBeenCalledWith('Password refused: account locked', {userId: admin.id});
  });

  it('a user whose access is removed is signed out at once and cannot sign in again', async () => {
    const actor = {name: ADMIN.name, keyId: null};
    const memberId = await addUser(t.db, workspaceId, {name: 'Riley Member', email: 'riley@example.test', password: 'riley starting pw', role: MEMBER_ROLE.member}, actor);
    const {token} = await signIn(t.db, {email: 'riley@example.test', password: 'riley starting pw'}, NOW);
    await removeUser(t.db, workspaceId, memberId, actor, NOW);
    expect(await authenticateSession(t.db, token, NOW)).toBeNull();
    await expect(signIn(t.db, {email: 'riley@example.test', password: 'riley starting pw'}, NOW)).rejects.toThrow(/no access to any workspace/);
  });

  it('changing one\'s password needs the current one, keeps this session and ends the others', async () => {
    const here = await signIn(t.db, {email: ADMIN.email, password: ADMIN.password}, NOW);
    const elsewhere = await signIn(t.db, {email: ADMIN.email, password: ADMIN.password}, NOW);
    const [user] = await t.db.select({id: users.id}).from(users).where(eq(users.email, 'morgan.admin@example.test'));
    await expect(changePassword(t.db, user.id, here.token, {currentPassword: 'not it at all', newPassword: 'a brand new password'}, NOW)).rejects.toThrow(/current password is wrong/);
    await expect(changePassword(t.db, user.id, here.token, {currentPassword: ADMIN.password, newPassword: 'short'}, NOW)).rejects.toThrow(/password needs/);
    await changePassword(t.db, user.id, here.token, {currentPassword: ADMIN.password, newPassword: 'a brand new password'}, NOW);
    expect(await authenticateSession(t.db, here.token, NOW)).not.toBeNull();
    expect(await authenticateSession(t.db, elsewhere.token, NOW)).toBeNull();
    await expect(signIn(t.db, {email: ADMIN.email, password: 'a brand new password'}, NOW)).resolves.toBeTruthy();
  });

  it('a token that is not a session token, or a garbage one, is never a session', async () => {
    expect(await authenticateSession(t.db, 'ar_not-a-session', NOW)).toBeNull();
    expect(await authenticateSession(t.db, `${SESSION_TOKEN_PREFIX}made-up`, NOW)).toBeNull();
  });
});
