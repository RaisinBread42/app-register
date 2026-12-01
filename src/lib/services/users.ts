import {timingSafeEqual, createHash} from 'node:crypto';
import {and, asc, eq, sql} from 'drizzle-orm';
import {AUDIT_ACTION, AUDIT_SUBJECT, MEMBER_ROLE, MEMBER_ROLES, USER_NAME_MAX_LENGTH, type AuditAction, type MemberRole} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {auditEvents, memberships, userSessions, users} from '@/lib/db/schema';
import {actorColumns, userActor, type Actor} from './actor';
import {ForbiddenError, NotFoundError, ValidationError, isUniqueViolation} from './errors';
import {hashPassword, validatePassword} from './passwords';
import {atMost, requiredText} from './validation';
import {ensureDefaultWorkspace} from './workspaces';

/**
 * [37] Users and their roles in a workspace (spec §9, D8). The first Admin is created by
 * the first-run setup, which asks for the old shared UI password, so only whoever ran the
 * register before can claim it. After that, Admins add users with a starting password and
 * a role, change roles, and remove access. A workspace always keeps at least one Admin.
 */

/** A user as the workspace sees them. The email is shown to Admins only (Settings › Users). */
export type UserView = {id: string; name: string; email: string; role: MemberRole; createdAt: Date};

export type NewUserInput = {name?: unknown; email?: unknown; password?: unknown; role?: unknown};
export type FirstAdminInput = {setupPassword?: unknown; name?: unknown; email?: unknown; password?: unknown};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LAST_ADMIN = 'A workspace needs at least one Admin: make someone else an Admin first';
const ALREADY_HERE = 'This person already has access to the workspace';
const NOT_FOUND = 'User not found';

/** True until the first user exists: then sign-in replaces setup for good. */
export async function isSetupNeeded(db: AppDatabase): Promise<boolean> {
  const [row] = await db.select({id: users.id}).from(users).limit(1);
  return !row;
}

/**
 * Creates the first Admin in the default workspace. Needs the old shared UI password
 * (`expected`); with none set, setup stays locked. Refused once any user exists.
 */
export async function createFirstAdmin(db: AppDatabase, input: FirstAdminInput, expected: string | undefined): Promise<{userId: string; workspaceId: string}> {
  if (!expected) {
    throw new ForbiddenError('First-run setup is locked: set UI_PASSWORD on the server, then enter it here');
  }
  if (typeof input.setupPassword !== 'string' || !sameSecret(input.setupPassword, expected)) {
    throw new ForbiddenError('The setup password is wrong');
  }
  const fields = await validateNewUser({...input, role: MEMBER_ROLE.admin});
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('first-admin'))`);
    if (!(await isSetupNeeded(tx))) {
      throw new ValidationError('Setup is already done: sign in instead');
    }
    const workspaceId = await ensureDefaultWorkspace(tx);
    const userId = newId();
    await tx.insert(users).values({id: userId, name: fields.name, email: fields.email, passwordHash: fields.passwordHash});
    await tx.insert(memberships).values({id: newId(), workspaceId, userId, role: MEMBER_ROLE.admin});
    await recordUserEvent(tx, workspaceId, userId, AUDIT_ACTION.userAdded, userActor(fields.name, userId), null, MEMBER_ROLE.admin);
    return {userId, workspaceId};
  });
}

/** Everyone with access to the workspace, by name. */
export async function listUsers(db: AppDatabase, workspaceId: string): Promise<UserView[]> {
  return db
    .select({id: users.id, name: users.name, email: users.email, role: memberships.role, createdAt: memberships.createdAt})
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.workspaceId, workspaceId))
    .orderBy(asc(users.name));
}

export async function getUser(db: AppDatabase, workspaceId: string, userId: string): Promise<UserView> {
  const user = (await listUsers(db, workspaceId)).find((row) => row.id === userId);
  if (!user) {
    throw new NotFoundError(NOT_FOUND);
  }
  return user;
}

/**
 * Gives someone access with a role. A new email gets a user with the starting password the
 * Admin chose; they change it after signing in. An email whose account has access to another
 * workspace is refused; one removed from everywhere comes back as the Admin enters it now.
 */
export async function addUser(db: AppDatabase, workspaceId: string, input: NewUserInput, actor: Actor): Promise<string> {
  const role = validRole(input.role);
  const fields = await validateNewUser(input);
  return db.transaction(async (tx) => {
    const [existing] = await tx.select({id: users.id}).from(users).where(eq(users.email, fields.email)).for('update');
    const userId = existing?.id ?? newId();
    if (existing) {
      await refuseIfMember(tx, workspaceId, existing.id);
      // Removed from everywhere earlier: back as the Admin enters them now, never with an old password.
      await tx.update(users).set({name: fields.name, passwordHash: fields.passwordHash, failedSignIns: 0, lockedUntil: null}).where(eq(users.id, userId));
    } else {
      await tx.insert(users).values({id: userId, name: fields.name, email: fields.email, passwordHash: fields.passwordHash});
    }
    try {
      await tx.insert(memberships).values({id: newId(), workspaceId, userId, role});
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ValidationError(ALREADY_HERE);
      }
      throw error;
    }
    await recordUserEvent(tx, workspaceId, userId, AUDIT_ACTION.userAdded, actor, null, role);
    return userId;
  });
}

/**
 * An account that already has access somewhere is never handed to another workspace: its
 * Admin would see that person's name and could not set their password. The answer names nothing.
 */
async function refuseIfMember(tx: AppDatabase, workspaceId: string, userId: string): Promise<void> {
  const [membership] = await tx.select({workspaceId: memberships.workspaceId}).from(memberships).where(eq(memberships.userId, userId)).limit(1);
  if (membership) {
    throw new ValidationError(membership.workspaceId === workspaceId ? ALREADY_HERE : 'This email is used by an account elsewhere: add them with another email');
  }
}

/** Changes a user's role; the last Admin cannot stop being one. */
export async function changeRole(db: AppDatabase, workspaceId: string, userId: string, input: {role?: unknown}, actor: Actor): Promise<void> {
  const role = validRole(input.role);
  await db.transaction(async (tx) => {
    const current = await lockMembership(tx, workspaceId, userId);
    if (current.role === role) {
      return;
    }
    if (current.role === MEMBER_ROLE.admin && (await adminCount(tx, workspaceId)) <= 1) {
      throw new ValidationError(LAST_ADMIN);
    }
    await tx.update(memberships).set({role}).where(eq(memberships.id, current.id));
    await recordUserEvent(tx, workspaceId, userId, AUDIT_ACTION.userRoleChanged, actor, current.role, role);
  });
}

/** Removes a user's access and ends their sessions here at once; the last Admin cannot be removed. */
export async function removeUser(db: AppDatabase, workspaceId: string, userId: string, actor: Actor, now = new Date()): Promise<void> {
  await db.transaction(async (tx) => {
    const current = await lockMembership(tx, workspaceId, userId);
    if (current.role === MEMBER_ROLE.admin && (await adminCount(tx, workspaceId)) <= 1) {
      throw new ValidationError(LAST_ADMIN);
    }
    await tx.delete(memberships).where(eq(memberships.id, current.id));
    await tx
      .update(userSessions)
      .set({revokedAt: now})
      .where(and(eq(userSessions.workspaceId, workspaceId), eq(userSessions.userId, userId), sql`${userSessions.revokedAt} is null`));
    await recordUserEvent(tx, workspaceId, userId, AUDIT_ACTION.userRemoved, actor, current.role, null);
  });
}

async function validateNewUser(input: NewUserInput): Promise<{name: string; email: string; passwordHash: string}> {
  return {
    name: atMost(requiredText(input.name, 'name'), USER_NAME_MAX_LENGTH, 'name'),
    email: validEmail(input.email),
    passwordHash: await hashPassword(validatePassword(input.password)),
  };
}

function validEmail(value: unknown): string {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!EMAIL_PATTERN.test(email)) {
    throw new ValidationError('A valid email is required');
  }
  return email;
}

function validRole(value: unknown): MemberRole {
  if (!(MEMBER_ROLES as readonly unknown[]).includes(value)) {
    throw new ValidationError(`Role must be one of: ${MEMBER_ROLES.join(', ')}`);
  }
  return value as MemberRole;
}

/** Locks the workspace's memberships, so two Admins demoting each other at once cannot leave none. */
async function lockMembership(tx: AppDatabase, workspaceId: string, userId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`memberships:${workspaceId}`}))`);
  const [row] = isUuid(userId)
    ? await tx
        .select({id: memberships.id, role: memberships.role})
        .from(memberships)
        .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, userId)))
    : [];
  if (!row) {
    throw new NotFoundError(NOT_FOUND);
  }
  return row;
}

async function adminCount(tx: AppDatabase, workspaceId: string): Promise<number> {
  const [row] = await tx
    .select({count: sql<number>`count(*)::int`})
    .from(memberships)
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.role, MEMBER_ROLE.admin)));
  return row.count;
}

/** Appends one user event (added, role changed, removed; [82] sign-in linked or signed up) to the workspace's audit trail. */
export async function recordUserEvent(
  tx: AppDatabase,
  workspaceId: string,
  userId: string,
  action: AuditAction,
  actor: Actor,
  fromValue: string | null,
  toValue: string | null,
): Promise<void> {
  await tx.insert(auditEvents).values({
    id: newId(),
    workspaceId,
    occurredAt: new Date(),
    ...actorColumns(actor),
    action,
    subjectKind: AUDIT_SUBJECT.user,
    subjectId: userId,
    fromValue,
    toValue,
  });
}

/** Constant-time compare: hashing first makes both sides the same length. */
function sameSecret(a: string, b: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(a), digest(b));
}
