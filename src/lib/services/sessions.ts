import {randomBytes} from 'node:crypto';
import {and, asc, eq, gt, isNull, lte, or, sql} from 'drizzle-orm';
import {SESSION_DAYS, SESSION_TOKEN_PREFIX, SIGN_IN_LOCK_MINUTES, SIGN_IN_MAX_FAILURES, type MemberRole} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import {memberships, userSessions, users, workspaces} from '@/lib/db/schema';
import {sha256Hex} from '@/lib/hash';
import {UnauthorizedError, ValidationError} from './errors';
import {UNKNOWN_USER_HASH, hashPassword, validatePassword, verifyPassword} from './passwords';

/**
 * [37] Signing in and sessions (D8: email and password). A session is a random token; only
 * its hash is stored. It belongs to one workspace, ends after SESSION_DAYS or at sign-out,
 * and stops working as soon as the user loses access to that workspace. Wrong passwords
 * lock the account for a while after SIGN_IN_MAX_FAILURES tries in a row. The answer to a
 * failed sign-in never says whether the email exists.
 */

export type SignedInUser = {id: string; name: string; email: string; role: MemberRole};
export type SessionStart = {token: string; expiresAt: Date; user: SignedInUser; workspace: {id: string; name: string}};
/** What the API knows about a request made with a session token. */
export type SessionAuth = {workspaceId: string; userId: string; userName: string; role: MemberRole; agentName: string | null};

const WRONG = 'Email or password is wrong, or the account is locked for a while after too many tries';
const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const TOKEN_BYTES = 32;

export async function signIn(db: AppDatabase, input: {email?: unknown; password?: unknown}, now = new Date()): Promise<SessionStart> {
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  const password = typeof input.password === 'string' ? input.password : '';
  const [user] = email ? await db.select().from(users).where(eq(users.email, email)) : [];
  if (!user) {
    // An unknown email is checked against a hash nothing matches, so it takes as long as a wrong password.
    await verifyPassword(password, UNKNOWN_USER_HASH);
    console.warn('Sign-in refused: unknown email');
    throw new UnauthorizedError(WRONG);
  }
  if (!(await isPasswordAccepted(db, user, password, now))) {
    throw new UnauthorizedError(WRONG);
  }
  const [membership] = await db
    .select({workspaceId: memberships.workspaceId, role: memberships.role, workspaceName: workspaces.name})
    .from(memberships)
    .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
    .where(eq(memberships.userId, user.id))
    .orderBy(asc(memberships.createdAt))
    .limit(1);
  if (!membership) {
    throw new UnauthorizedError('This account has no access to any workspace: ask an Admin to add you');
  }
  const session = await startSession(db, user.id, membership.workspaceId, now);
  return {
    ...session,
    user: {id: user.id, name: user.name, email: user.email, role: membership.role},
    workspace: {id: membership.workspaceId, name: membership.workspaceName},
  };
}

/** A new session for a user in a workspace: the token to give them, and when it ends. */
export async function startSession(db: AppDatabase, userId: string, workspaceId: string, now = new Date()): Promise<{token: string; expiresAt: Date}> {
  const token = `${SESSION_TOKEN_PREFIX}${randomBytes(TOKEN_BYTES).toString('base64url')}`;
  const expiresAt = new Date(now.getTime() + SESSION_DAYS * DAY_MS);
  await db.insert(userSessions).values({id: newId(), workspaceId, userId, tokenHash: sha256Hex(token), expiresAt});
  return {token, expiresAt};
}

/** Who a session token is, or null when it is unknown, ended, expired, or its user lost access. */
export async function authenticateSession(db: AppDatabase, token: string, now = new Date()): Promise<SessionAuth | null> {
  if (!token.startsWith(SESSION_TOKEN_PREFIX)) {
    return null;
  }
  const [row] = await db
    .select({workspaceId: userSessions.workspaceId, userId: users.id, userName: users.name, role: memberships.role, agentName: userSessions.agentName})
    .from(userSessions)
    .innerJoin(users, eq(users.id, userSessions.userId))
    .innerJoin(memberships, and(eq(memberships.userId, userSessions.userId), eq(memberships.workspaceId, userSessions.workspaceId)))
    .where(and(eq(userSessions.tokenHash, sha256Hex(token)), isNull(userSessions.revokedAt), gt(userSessions.expiresAt, now)));
  return row ?? null;
}

/** Signs out: the token stops working at once. Unknown or already-ended tokens are left as they are. */
export async function endSession(db: AppDatabase, token: string, now = new Date()): Promise<void> {
  await db
    .update(userSessions)
    .set({revokedAt: now})
    .where(and(eq(userSessions.tokenHash, sha256Hex(token)), isNull(userSessions.revokedAt)));
}

/** Who is signed in, for the UI: the user with their role here, and the workspace. */
export async function sessionUser(
  db: AppDatabase,
  auth: {workspaceId: string; userId: string; role: MemberRole},
): Promise<{user: SignedInUser; workspace: {id: string; name: string}}> {
  const [row] = await db
    .select({name: users.name, email: users.email, workspaceName: workspaces.name})
    .from(users)
    .innerJoin(workspaces, eq(workspaces.id, auth.workspaceId))
    .where(eq(users.id, auth.userId));
  return {user: {id: auth.userId, name: row.name, email: row.email, role: auth.role}, workspace: {id: auth.workspaceId, name: row.workspaceName}};
}

/** Changes the signed-in user's own password; the current one is required. Their other sessions end. */
export async function changePassword(
  db: AppDatabase,
  userId: string,
  currentToken: string,
  input: {currentPassword?: unknown; newPassword?: unknown},
  now = new Date(),
): Promise<void> {
  const newPassword = validatePassword(input.newPassword);
  const [user] = await db.select({id: users.id, passwordHash: users.passwordHash}).from(users).where(eq(users.id, userId));
  const current = typeof input.currentPassword === 'string' ? input.currentPassword : '';
  // The same lock as signing in: a session left open must not let anyone guess the password without limit.
  if (!user || !(await isPasswordAccepted(db, user, current, now))) {
    throw new ValidationError('The current password is wrong, or the account is locked for a while after too many tries');
  }
  await db.transaction(async (tx) => {
    await tx.update(users).set({passwordHash: await hashPassword(newPassword)}).where(eq(users.id, userId));
    await tx
      .update(userSessions)
      .set({revokedAt: now})
      .where(and(eq(userSessions.userId, userId), isNull(userSessions.revokedAt), sql`${userSessions.tokenHash} <> ${sha256Hex(currentToken)}`));
  });
}

/**
 * One password check under the lock. The try is counted before the password is checked, so a burst of
 * parallel guesses cannot all slip under SIGN_IN_MAX_FAILURES. True only for the right password within
 * the limit on an account that is not locked. Logs name the user by id only, never by email or name.
 */
async function isPasswordAccepted(db: AppDatabase, user: {id: string; passwordHash: string}, password: string, now: Date): Promise<boolean> {
  const tries = await countTry(db, user.id, now);
  const isMatch = await verifyPassword(password, user.passwordHash);
  if (tries === null) {
    console.warn('Password refused: account locked', {userId: user.id});
    return false;
  }
  if (isMatch && tries <= SIGN_IN_MAX_FAILURES) {
    await db.update(users).set({failedSignIns: 0, lockedUntil: null}).where(eq(users.id, user.id));
    return true;
  }
  console.warn(isMatch ? 'Password refused: too many tries' : 'Password refused: wrong password', {userId: user.id});
  if (tries >= SIGN_IN_MAX_FAILURES) {
    const lockedUntil = new Date(now.getTime() + SIGN_IN_LOCK_MINUTES * MINUTE_MS);
    await db.update(users).set({failedSignIns: 0, lockedUntil}).where(eq(users.id, user.id));
    console.warn('Account locked after repeated wrong passwords', {userId: user.id, lockedUntil: lockedUntil.toISOString()});
  }
  return false;
}

/** Counts one more try in a row, in one statement; null while the account is locked. */
async function countTry(db: AppDatabase, userId: string, now: Date): Promise<number | null> {
  const [row] = await db
    .update(users)
    .set({failedSignIns: sql`${users.failedSignIns} + 1`})
    .where(and(eq(users.id, userId), or(isNull(users.lockedUntil), lte(users.lockedUntil, now))))
    .returning({tries: users.failedSignIns});
  return row?.tries ?? null;
}
