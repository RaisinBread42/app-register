import {and, eq, isNull, ne} from 'drizzle-orm';
import {AUDIT_ACTION, AUTH_PROVIDER, EXTERNAL_SIGN_IN_PASSWORD_HASH, SIGN_IN_ERROR, USER_NAME_MAX_LENGTH, type AuditAction} from '@/lib/constants';
import type {CognitoSettings} from '@/lib/auth-provider';
import type {AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import {memberships, userSessions, users} from '@/lib/db/schema';
import {userActor} from './actor';
import {cognitoIdentity, type CognitoIdentity, type Fetch} from './cognito';
import {SignInRefusedError, UnauthorizedError, ValidationError, isUniqueViolation} from './errors';
import {startSession} from './sessions';
import {recordUserEvent} from './users';
import {acceptPendingInvitations, countWorkspaceCreation, createWorkspace, startingWorkspace, workspaceName, type MyWorkspace} from './workspaces';

/**
 * [82] After Cognito managed login: who the person is in App Register, then a session of App Register's own (so API
 * keys and agent connections are unchanged).
 * - Matched by their Cognito subject in this user pool first. Their email follows Cognito's verified one, unless
 *   another account has it: then it stays, the sign-in is refused in words, and that is an audit event.
 * - Otherwise linked by verified email to an existing account, so UAT's users keep their workspaces: only a plain
 *   ASCII email, and never an account linked to a different subject of the same pool (one linked to a replaced pool
 *   is re-linked). Linking ends every earlier session of the account, opened with its password.
 * - Otherwise a new user (sign-up is open).
 * Then pending invitations become memberships ([81]). Access needs a membership: someone in no workspace gets no
 * session. [111] They can start their own instead: the sign-in page asks for a name and signs them in with Cognito once
 * more with it (`workspaceName`), and only then, with the person proved again and still in no workspace, is it made, with
 * them as its Admin on the free plan, within the rate limit. Someone invited goes into that workspace and none is made.
 * The session starts in their starting workspace ([81]), as password sign-in does. Every link and sign-up is an audit
 * event in each of the person's workspaces. Logs name users by id only, never by email.
 */

export type CognitoSessionStart = {token: string; expiresAt: Date; workspace: {id: string; name: string}};
/** `workspaceName`: [111] the workspace to start if the person turns out to be in none (absent: none is made). */
export type CognitoSignInInput = {code?: unknown; codeVerifier?: unknown; nonce?: unknown; workspaceName?: unknown};

/** Codes, verifiers and nonces are short; anything longer is not one. */
const VALUE_MAX_LENGTH = 2048;
const LINKED_ELSEWHERE = 'This account is linked to a different sign-in. Ask an Admin.';
const EMAIL_TAKEN = 'Your email address belongs to another account in App Register. Ask an Admin.';
const TRY_AGAIN = 'Signing in with AWS Cognito did not work. Please try again.';

const noWorkspace = (email: string) =>
  `You're signed in as ${email}, but you're not in any workspace yet. Name a workspace to start your own, or ask an Admin to invite you.`;

/** What one sign-in came to: a session, or a refusal to give once what had to be kept (a new account, an audit event) is saved. */
type Outcome = {session: CognitoSessionStart} | {refusal: SignInRefusedError};

/** `visitor`: [111] the visitor's address, which the rate limit on starting a workspace counts. */
export async function signInWithCognito(
  db: AppDatabase,
  settings: CognitoSettings,
  input: CognitoSignInInput,
  send: Fetch = fetch,
  now = new Date(),
  visitor: string | null = null,
): Promise<CognitoSessionStart> {
  // Checked before the code is used, so a bad name costs no sign-in.
  const ownWorkspaceName = input.workspaceName === undefined || input.workspaceName === null ? null : workspaceName(input.workspaceName);
  const identity = await cognitoIdentity(
    settings,
    {code: requiredValue(input.code), codeVerifier: requiredValue(input.codeVerifier), nonce: requiredValue(input.nonce)},
    send,
    now,
  );
  let outcome: Outcome;
  try {
    outcome = await db.transaction(async (tx): Promise<Outcome> => {
      const match = await findOrCreateUser(tx, identity, now);
      if ('refusal' in match) {
        return match;
      }
      const {userId, name, change} = match;
      await acceptPendingInvitations(tx, userId, identity.email, now);
      const workspace = (await startingWorkspace(tx, userId)) ?? (ownWorkspaceName ? await startOwnWorkspace(tx, userId, ownWorkspaceName, visitor, now) : null);
      if (!workspace) {
        console.info('Cognito sign-in: no workspace yet', {userId});
        return {refusal: new SignInRefusedError(noWorkspace(identity.email), SIGN_IN_ERROR.noWorkspace, identity.email)};
      }
      if (change) {
        await recordInEachWorkspace(tx, userId, name, change);
      }
      const session = await startSession(tx, userId, workspace.id, now);
      return {session: {...session, workspace: {id: workspace.id, name: workspace.name}}};
    });
  } catch (error) {
    // Two first sign-ins of the same person at once: the second finds the account taken; signing in again works.
    if (isUniqueViolation(error)) {
      throw new UnauthorizedError(TRY_AGAIN);
    }
    throw error;
  }
  if ('refusal' in outcome) {
    throw outcome.refusal;
  }
  return outcome.session;
}

/** [111] Someone in no workspace who named one: it is made with them as its Admin, on the free plan, within the rate limit. */
async function startOwnWorkspace(tx: AppDatabase, userId: string, name: string, visitor: string | null, now: Date): Promise<MyWorkspace> {
  countWorkspaceCreation(userId, visitor, now);
  const workspace = await createWorkspace(tx, userId, name, null, now);
  console.info('Cognito sign-in started their own workspace', {userId, workspaceId: workspace.id});
  return workspace;
}

type Match = {userId: string; name: string; change: AuditAction | null} | {refusal: SignInRefusedError};

async function findOrCreateUser(tx: AppDatabase, identity: CognitoIdentity, now: Date): Promise<Match> {
  const [bySubject] = await tx
    .select({id: users.id, name: users.name, email: users.email})
    .from(users)
    .where(and(eq(users.authSubject, identity.subject), eq(users.authIssuer, identity.issuer)));
  if (bySubject) {
    return followVerifiedEmail(tx, bySubject, identity, now);
  }
  const [byEmail] = identity.isAsciiEmail
    ? await tx
        .select({id: users.id, name: users.name, authSubject: users.authSubject, authIssuer: users.authIssuer})
        .from(users)
        .where(eq(users.email, identity.email))
        .for('update')
    : [];
  if (byEmail) {
    // A verified email can move between Cognito accounts: an account linked to another user of this same pool is never
    // taken over. One linked to a pool that has been replaced is re-linked to the new pool.
    if (byEmail.authSubject !== null && byEmail.authIssuer === identity.issuer) {
      console.warn('Cognito sign-in refused: account linked to another subject', {userId: byEmail.id});
      return {refusal: new SignInRefusedError(LINKED_ELSEWHERE, SIGN_IN_ERROR.linkedElsewhere)};
    }
    await tx.update(users).set({authSubject: identity.subject, authIssuer: identity.issuer, emailVerifiedAt: now}).where(eq(users.id, byEmail.id));
    // Sessions opened with the account's password (perhaps by whoever set it) end: from now on it is the mailbox's owner.
    await tx.update(userSessions).set({revokedAt: now}).where(and(eq(userSessions.userId, byEmail.id), isNull(userSessions.revokedAt)));
    console.info('Cognito sign-in linked to an existing user', {userId: byEmail.id, isRelink: byEmail.authSubject !== null});
    return {userId: byEmail.id, name: byEmail.name, change: AUDIT_ACTION.userSignInLinked};
  }
  if (await isEmailTaken(tx, identity.email)) {
    // Only a non-ASCII email gets here: it lower-cases onto an account it may not link to.
    console.warn('Cognito sign-in refused: a non-ASCII email matches an existing account');
    return {refusal: new SignInRefusedError(EMAIL_TAKEN, SIGN_IN_ERROR.emailTaken)};
  }
  const userId = newId();
  const name = identity.name.slice(0, USER_NAME_MAX_LENGTH);
  await tx.insert(users).values({
    id: userId,
    name,
    email: identity.email,
    passwordHash: EXTERNAL_SIGN_IN_PASSWORD_HASH,
    authSubject: identity.subject,
    authIssuer: identity.issuer,
    emailVerifiedAt: now,
  });
  console.info('Cognito sign-in created a user', {userId});
  return {userId, name, change: AUDIT_ACTION.userSignedUp};
}

/** A known person's email follows Cognito's verified one, unless another account has it: then it stays, in words and in the audit trail. */
async function followVerifiedEmail(tx: AppDatabase, user: {id: string; name: string; email: string}, identity: CognitoIdentity, now: Date): Promise<Match> {
  if (user.email !== identity.email && (await isEmailTaken(tx, identity.email, user.id))) {
    console.warn('Cognito sign-in refused: the new email belongs to another account', {userId: user.id});
    await recordInEachWorkspace(tx, user.id, user.name, AUDIT_ACTION.userEmailChangeRefused);
    return {refusal: new SignInRefusedError(EMAIL_TAKEN, SIGN_IN_ERROR.emailTaken)};
  }
  await tx.update(users).set({email: identity.email, emailVerifiedAt: now}).where(eq(users.id, user.id));
  return {userId: user.id, name: user.name, change: null};
}

async function isEmailTaken(tx: AppDatabase, email: string, exceptUserId?: string): Promise<boolean> {
  const [row] = await tx
    .select({id: users.id})
    .from(users)
    .where(and(eq(users.email, email), exceptUserId ? ne(users.id, exceptUserId) : undefined))
    .limit(1);
  return Boolean(row);
}

async function recordInEachWorkspace(tx: AppDatabase, userId: string, name: string, action: AuditAction): Promise<void> {
  const memberOf = await tx.select({workspaceId: memberships.workspaceId}).from(memberships).where(eq(memberships.userId, userId));
  for (const {workspaceId} of memberOf) {
    await recordUserEvent(tx, workspaceId, userId, action, userActor(name, userId), null, AUTH_PROVIDER.cognito);
  }
}

function requiredValue(value: unknown): string {
  if (typeof value !== 'string' || value === '' || value.length > VALUE_MAX_LENGTH) {
    throw new ValidationError('code, codeVerifier and nonce are required');
  }
  return value;
}
