import {and, eq, isNull} from 'drizzle-orm';
import {
  AUDIT_ACTION,
  AUTH_PROVIDER,
  EXTERNAL_SIGN_IN_PASSWORD_HASH,
  OWN_WORKSPACE_SUFFIX,
  USER_NAME_MAX_LENGTH,
  WORKSPACE_NAME_MAX_LENGTH,
  type AuditAction,
} from '@/lib/constants';
import type {CognitoSettings} from '@/lib/auth-provider';
import type {AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import {memberships, users} from '@/lib/db/schema';
import {userActor} from './actor';
import {cognitoIdentity, type CognitoIdentity, type Fetch} from './cognito';
import {UnauthorizedError, ValidationError, isUniqueViolation} from './errors';
import {startSession} from './sessions';
import {recordUserEvent} from './users';
import {acceptPendingInvitations, createWorkspace, startingWorkspace} from './workspaces';

/**
 * [82] After Cognito managed login: who the person is in App Register, then a session of App Register's own (so API
 * keys and agent connections are unchanged). Matched by their Cognito subject first; otherwise linked by their verified
 * email to an existing user, so UAT's users keep their workspaces; otherwise a new user. Then pending workspace
 * invitations become memberships ([81]); someone still in no workspace gets one of their own ("<name>'s workspace",
 * [81] `createWorkspace`). The session starts in their starting workspace ([81] `startingWorkspace`), as password
 * sign-in does.
 * Every link and sign-up is an audit event in each workspace the person belongs to. Logs name users by id only.
 */

export type CognitoSessionStart = {token: string; expiresAt: Date; workspace: {id: string; name: string}};
export type CognitoSignInInput = {code?: unknown; codeVerifier?: unknown; nonce?: unknown};

/** Codes, verifiers and nonces are short; anything longer is not one. */
const VALUE_MAX_LENGTH = 2048;
const LINKED_ELSEWHERE = 'This email already belongs to another sign-in. Ask an Admin for help.';

export async function signInWithCognito(
  db: AppDatabase,
  settings: CognitoSettings,
  input: CognitoSignInInput,
  send: Fetch = fetch,
  now = new Date(),
): Promise<CognitoSessionStart> {
  const identity = await cognitoIdentity(
    settings,
    {code: requiredValue(input.code), codeVerifier: requiredValue(input.codeVerifier), nonce: requiredValue(input.nonce)},
    send,
    now,
  );
  try {
    return await db.transaction(async (tx) => {
      const {userId, name, change} = await findOrCreateUser(tx, identity);
      await acceptPendingInvitations(tx, userId, identity.email);
      // Someone in no workspace yet (no invitation) gets one of their own, as its Admin, with the first-run checklist.
      const workspace = (await startingWorkspace(tx, userId)) ?? (await createWorkspace(tx, userId, ownWorkspaceName(identity), now));
      if (change) {
        const memberOf = await tx.select({workspaceId: memberships.workspaceId}).from(memberships).where(eq(memberships.userId, userId));
        for (const {workspaceId} of memberOf) {
          await recordUserEvent(tx, workspaceId, userId, change, userActor(name, userId), null, AUTH_PROVIDER.cognito);
        }
      }
      const session = await startSession(tx, userId, workspace.id, now);
      return {...session, workspace: {id: workspace.id, name: workspace.name}};
    });
  } catch (error) {
    // Two first sign-ins of the same person at once: the second finds the account taken; signing in again works.
    if (isUniqueViolation(error)) {
      throw new UnauthorizedError('Signing in with AWS Cognito did not work. Please try again.');
    }
    throw error;
  }
}

type Match = {userId: string; name: string; change: AuditAction | null};

async function findOrCreateUser(tx: AppDatabase, identity: CognitoIdentity): Promise<Match> {
  const [bySubject] = await tx.select({id: users.id, name: users.name}).from(users).where(eq(users.authSubject, identity.subject));
  if (bySubject) {
    return {userId: bySubject.id, name: bySubject.name, change: null};
  }
  const [byEmail] = await tx
    .select({id: users.id, name: users.name, authSubject: users.authSubject})
    .from(users)
    .where(eq(users.email, identity.email))
    .for('update');
  if (byEmail) {
    // A verified email can move between Cognito accounts; an account already linked to another one is never taken over.
    if (byEmail.authSubject !== null) {
      console.warn('Cognito sign-in refused: email linked to another subject', {userId: byEmail.id});
      throw new UnauthorizedError(LINKED_ELSEWHERE);
    }
    await tx.update(users).set({authSubject: identity.subject}).where(and(eq(users.id, byEmail.id), isNull(users.authSubject)));
    console.info('Cognito sign-in linked to an existing user', {userId: byEmail.id});
    return {userId: byEmail.id, name: byEmail.name, change: AUDIT_ACTION.userSignInLinked};
  }
  const userId = newId();
  const name = identity.name.slice(0, USER_NAME_MAX_LENGTH);
  await tx.insert(users).values({id: userId, name, email: identity.email, passwordHash: EXTERNAL_SIGN_IN_PASSWORD_HASH, authSubject: identity.subject});
  console.info('Cognito sign-in created a user', {userId});
  return {userId, name, change: AUDIT_ACTION.userSignedUp};
}

/** "<given name or username>'s workspace", cut to fit a workspace name. */
function ownWorkspaceName(identity: CognitoIdentity): string {
  return `${identity.firstName.slice(0, WORKSPACE_NAME_MAX_LENGTH - OWN_WORKSPACE_SUFFIX.length)}${OWN_WORKSPACE_SUFFIX}`;
}

function requiredValue(value: unknown): string {
  if (typeof value !== 'string' || value === '' || value.length > VALUE_MAX_LENGTH) {
    throw new ValidationError('code, codeVerifier and nonce are required');
  }
  return value;
}
