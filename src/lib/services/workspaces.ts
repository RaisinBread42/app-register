import {and, asc, desc, eq, isNull, sql} from 'drizzle-orm';
import {
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  DEFAULT_WORKSPACE_NAME,
  DEFAULT_WORKSPACE_SLUG,
  MEMBER_ROLE,
  WORKSPACE_NAME_MAX_LENGTH,
  WORKSPACE_SLUG_FALLBACK,
  type AuditAction,
  type AuditSubject,
  type MemberRole,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {auditEvents, memberships, userSessions, users, workspaceInvitations, workspaces} from '@/lib/db/schema';
import {actorColumns, userActor, type Actor} from './actor';
import {ForbiddenError, NotFoundError, ValidationError, isUniqueViolation} from './errors';
import {atMost, requiredText, validEmail, validRole} from './validation';

/** Creates the default workspace if missing and returns its id. Safe to run repeatedly. */
export async function ensureDefaultWorkspace(db: AppDatabase): Promise<string> {
  await db
    .insert(workspaces)
    .values({id: newId(), name: DEFAULT_WORKSPACE_NAME, slug: DEFAULT_WORKSPACE_SLUG})
    .onConflictDoNothing({target: workspaces.slug});
  return (await findDefaultWorkspaceId(db)) as string;
}

async function findDefaultWorkspaceId(db: AppDatabase): Promise<string | undefined> {
  const [row] = await db
    .select({id: workspaces.id})
    .from(workspaces)
    .where(eq(workspaces.slug, DEFAULT_WORKSPACE_SLUG));
  return row?.id;
}

/** [37] The workspace's id and name, as the signed-in shell shows it. */
export async function getWorkspace(db: AppDatabase, workspaceId: string): Promise<{id: string; name: string}> {
  const [row] = await db.select({id: workspaces.id, name: workspaces.name}).from(workspaces).where(eq(workspaces.id, workspaceId));
  return row;
}

/** Why a new application or person is refused while demo data is loaded. */
export const DEMO_DATA_ONLY = 'This workspace holds demo data: remove it first (on the Overview), so your own applications never mix with it.';

/**
 * [38] Refuses new applications and people while the workspace holds demo data (D14), so real data never mixes
 * with it. Call it inside the transaction that writes: it shares the workspace row's lock, so loading demo data
 * at the same moment waits for that write, or the write waits for it.
 */
export async function assertNoDemoData(tx: AppDatabase, workspaceId: string, reason = DEMO_DATA_ONLY): Promise<void> {
  const [row] = await tx.select({demoLoadedAt: workspaces.demoLoadedAt}).from(workspaces).where(eq(workspaces.id, workspaceId)).for('share');
  if (row?.demoLoadedAt) {
    throw new ValidationError(reason);
  }
}

/** Why the CSV export is refused while demo data is loaded: a file of it would pass for the real inventory. */
export const DEMO_DATA_NOT_EXPORTED = 'Demo data is fictional, so it is not exported: remove it and add your own applications first.';

/** [38] Whether the workspace holds demo data now (no lock: for reads and runs that only skip work). */
export async function hasDemoData(db: AppDatabase, workspaceId: string): Promise<boolean> {
  const [row] = await db.select({demoLoadedAt: workspaces.demoLoadedAt}).from(workspaces).where(eq(workspaces.id, workspaceId));
  return Boolean(row?.demoLoadedAt);
}

/*
 * [81] Workspaces: one per client the IT team looks after. Anyone signed in can create one and becomes its Admin. A
 * session works in one workspace at a time and can switch only to a workspace where its person has a membership. An
 * Admin renames the workspace and adds members by email: someone with an account at once, anyone else through an
 * invitation that becomes a membership the first time they sign in with that email. Every change is an audit event.
 */

/** A workspace as its member sees it in the switcher. */
export type MyWorkspace = {id: string; name: string; role: MemberRole};
/** An invitation, as Settings › Workspace lists it (Admins only: it holds an email). */
export type InvitationView = {id: string; email: string; role: MemberRole; invitedBy: string | null; createdAt: Date; acceptedAt: Date | null; revokedAt: Date | null};
/** What inviting an email did: added someone who has an account, or left an invitation for them. */
export type InviteResult = {userId: string; invitationId: null} | {userId: null; invitationId: string};

const ALREADY_MEMBER = 'This person is already a member of the workspace';
const ALREADY_INVITED = 'This email already has an open invitation to the workspace';
const NOT_A_MEMBER = 'Workspace not found';
const INVITATION_NOT_FOUND = 'Invitation not found';
/** Anything but a-z and 0-9 becomes one dash in a slug. */
const SLUG_SEPARATORS = /[^a-z0-9]+/g;
const SLUG_EDGE_DASHES = /^-+|-+$/g;
const SLUG_SUFFIX_LENGTH = 8;

function workspaceName(value: unknown): string {
  return atMost(requiredText(value, 'name'), WORKSPACE_NAME_MAX_LENGTH, 'name');
}

/** The slug a name gives: lower case, a-z and 0-9 with dashes between. A name with neither gets a fixed word. */
function slugFor(name: string): string {
  const slug = name.toLowerCase().replace(SLUG_SEPARATORS, '-').replace(SLUG_EDGE_DASHES, '');
  return slug === '' ? WORKSPACE_SLUG_FALLBACK : slug;
}

/** Creates a workspace with the person as its Admin, and makes it their last-used one, so they land in it. */
export async function createWorkspace(db: AppDatabase, userId: string, name: unknown, now = new Date()): Promise<MyWorkspace> {
  const cleanName = workspaceName(name);
  return db.transaction(async (tx) => {
    const [user] = await tx.select({name: users.name}).from(users).where(eq(users.id, userId));
    if (!user) {
      throw new ForbiddenError('Sign in to create a workspace');
    }
    const id = newId();
    const base = slugFor(cleanName);
    const [inserted] = await tx.insert(workspaces).values({id, name: cleanName, slug: base}).onConflictDoNothing({target: workspaces.slug}).returning({id: workspaces.id});
    if (!inserted) {
      // The slug is taken: a short random part keeps it unique without asking the person for another name.
      await tx.insert(workspaces).values({id, name: cleanName, slug: `${base}-${newId().slice(0, SLUG_SUFFIX_LENGTH)}`});
    }
    await tx.insert(memberships).values({id: newId(), workspaceId: id, userId, role: MEMBER_ROLE.admin, lastUsedAt: now});
    await recordWorkspaceEvent(tx, id, AUDIT_ACTION.workspaceCreated, userActor(user.name, userId), AUDIT_SUBJECT.workspace, id, null, cleanName, now);
    return {id, name: cleanName, role: MEMBER_ROLE.admin};
  });
}

/** Every workspace the person is a member of, by name, with their role in each. */
export async function listMyWorkspaces(db: AppDatabase, userId: string): Promise<MyWorkspace[]> {
  return db
    .select({id: workspaces.id, name: workspaces.name, role: memberships.role})
    .from(memberships)
    .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
    .where(eq(memberships.userId, userId))
    .orderBy(asc(workspaces.name), asc(workspaces.id));
}

/**
 * The workspace a new session starts in: the one the person last switched to or created, else the first they joined.
 * Null when they have no membership at all.
 */
export async function startingWorkspace(db: AppDatabase, userId: string): Promise<MyWorkspace | null> {
  const [row] = await db
    .select({id: workspaces.id, name: workspaces.name, role: memberships.role})
    .from(memberships)
    .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
    .where(eq(memberships.userId, userId))
    .orderBy(sql`${memberships.lastUsedAt} desc nulls last`, asc(memberships.createdAt))
    .limit(1);
  return row ?? null;
}

/**
 * Moves a signed-in session to another workspace of its person. A workspace they are not a member of is a 404, so the
 * answer never says whether it exists. An AI agent's session is bound to the workspace it was approved for and never moves.
 */
export async function switchWorkspace(db: AppDatabase, sessionId: string, workspaceId: string, now = new Date()): Promise<MyWorkspace> {
  return db.transaction(async (tx) => {
    const [session] = await tx
      .select({userId: userSessions.userId, agentName: userSessions.agentName})
      .from(userSessions)
      .where(and(eq(userSessions.id, sessionId), isNull(userSessions.revokedAt)));
    if (!session) {
      throw new ForbiddenError('Sign in to switch workspace');
    }
    if (session.agentName) {
      throw new ForbiddenError('An AI agent works in one workspace: connect it again to work in another');
    }
    const [membership] = isUuid(workspaceId)
      ? await tx
          .select({id: memberships.id, role: memberships.role, name: workspaces.name})
          .from(memberships)
          .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
          .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, session.userId)))
      : [];
    if (!membership) {
      throw new NotFoundError(NOT_A_MEMBER);
    }
    await tx.update(userSessions).set({workspaceId}).where(eq(userSessions.id, sessionId));
    await tx.update(memberships).set({lastUsedAt: now}).where(eq(memberships.id, membership.id));
    return {id: workspaceId, name: membership.name, role: membership.role};
  });
}

/** An Admin renames the workspace; the slug stays, so nothing that links to it breaks. The same name again changes nothing. */
export async function renameWorkspace(db: AppDatabase, workspaceId: string, name: unknown, actor: Actor, now = new Date()): Promise<{id: string; name: string}> {
  const cleanName = workspaceName(name);
  return db.transaction(async (tx) => {
    const [current] = await tx.select({name: workspaces.name}).from(workspaces).where(eq(workspaces.id, workspaceId)).for('update');
    if (current.name !== cleanName) {
      await tx.update(workspaces).set({name: cleanName}).where(eq(workspaces.id, workspaceId));
      await recordWorkspaceEvent(tx, workspaceId, AUDIT_ACTION.workspaceRenamed, actor, AUDIT_SUBJECT.workspace, workspaceId, current.name, cleanName, now);
    }
    return {id: workspaceId, name: cleanName};
  });
}

/**
 * An Admin adds someone by email with a role. Someone who already has an account becomes a member at once; anyone
 * else gets an open invitation, which becomes a membership the first time they sign in with that email.
 */
export async function inviteMember(
  db: AppDatabase,
  workspaceId: string,
  input: {email?: unknown; role?: unknown},
  actor: Actor,
  now = new Date(),
): Promise<InviteResult> {
  const email = validEmail(input.email);
  const role = validRole(input.role);
  return db.transaction(async (tx) => {
    const [user] = await tx.select({id: users.id}).from(users).where(eq(users.email, email));
    if (user) {
      const [added] = await tx.insert(memberships).values({id: newId(), workspaceId, userId: user.id, role}).onConflictDoNothing().returning({id: memberships.id});
      if (!added) {
        throw new ValidationError(ALREADY_MEMBER);
      }
      await recordWorkspaceEvent(tx, workspaceId, AUDIT_ACTION.userAdded, actor, AUDIT_SUBJECT.user, user.id, null, role, now);
      return {userId: user.id, invitationId: null};
    }
    const invitationId = newId();
    try {
      await tx.insert(workspaceInvitations).values({id: invitationId, workspaceId, email, role, invitedByUserId: actor.userId ?? null, createdAt: now});
    } catch (error) {
      throw isUniqueViolation(error) ? new ValidationError(ALREADY_INVITED) : error;
    }
    await recordWorkspaceEvent(tx, workspaceId, AUDIT_ACTION.invitationCreated, actor, AUDIT_SUBJECT.invitation, invitationId, null, role, now);
    return {userId: null, invitationId};
  });
}

const invitationColumns = {
  id: workspaceInvitations.id,
  email: workspaceInvitations.email,
  role: workspaceInvitations.role,
  invitedBy: users.name,
  createdAt: workspaceInvitations.createdAt,
  acceptedAt: workspaceInvitations.acceptedAt,
  revokedAt: workspaceInvitations.revokedAt,
};

/** The workspace's open invitations, newest first. */
export async function listInvitations(db: AppDatabase, workspaceId: string): Promise<InvitationView[]> {
  return db
    .select(invitationColumns)
    .from(workspaceInvitations)
    .leftJoin(users, eq(users.id, workspaceInvitations.invitedByUserId))
    .where(and(eq(workspaceInvitations.workspaceId, workspaceId), isNull(workspaceInvitations.acceptedAt), isNull(workspaceInvitations.revokedAt)))
    .orderBy(desc(workspaceInvitations.createdAt), asc(workspaceInvitations.id));
}

/** One invitation of the workspace, open or not, with when it was accepted or revoked. */
export async function getInvitation(db: AppDatabase, workspaceId: string, invitationId: string): Promise<InvitationView> {
  const [row] = isUuid(invitationId)
    ? await db
        .select(invitationColumns)
        .from(workspaceInvitations)
        .leftJoin(users, eq(users.id, workspaceInvitations.invitedByUserId))
        .where(and(eq(workspaceInvitations.workspaceId, workspaceId), eq(workspaceInvitations.id, invitationId)))
    : [];
  if (!row) {
    throw new NotFoundError(INVITATION_NOT_FOUND);
  }
  return row;
}

/** An Admin revokes an open invitation: it can never be accepted. Revoking it again changes nothing; an accepted one cannot be. */
export async function revokeInvitation(db: AppDatabase, workspaceId: string, invitationId: string, actor: Actor, now = new Date()): Promise<void> {
  await db.transaction(async (tx) => {
    const invitation = await getInvitation(tx, workspaceId, invitationId);
    if (invitation.acceptedAt) {
      throw new ValidationError('This invitation was already accepted: remove the member in Settings › Users instead');
    }
    const [revoked] = await tx
      .update(workspaceInvitations)
      .set({revokedAt: now})
      .where(and(eq(workspaceInvitations.id, invitationId), isNull(workspaceInvitations.acceptedAt), isNull(workspaceInvitations.revokedAt)))
      .returning({id: workspaceInvitations.id});
    if (revoked) {
      await recordWorkspaceEvent(tx, workspaceId, AUDIT_ACTION.invitationRevoked, actor, AUDIT_SUBJECT.invitation, invitationId, invitation.role, null, now);
    }
  });
}

/**
 * Turns every open invitation for this email into a membership, after someone signs in with it (sign-in calls it; #82
 * calls it with the email the identity provider verified). Only the account whose own email it is can accept: any
 * other pair accepts nothing. A revoked invitation never becomes a membership. Returns the workspaces joined.
 */
export async function acceptPendingInvitations(db: AppDatabase, userId: string, email: string, now = new Date()): Promise<string[]> {
  const address = email.trim().toLowerCase();
  return db.transaction(async (tx) => {
    const [user] = await tx.select({name: users.name, email: users.email}).from(users).where(eq(users.id, userId));
    if (!user || user.email !== address) {
      return [];
    }
    const open = await tx
      .select({id: workspaceInvitations.id, workspaceId: workspaceInvitations.workspaceId, role: workspaceInvitations.role})
      .from(workspaceInvitations)
      .where(and(eq(workspaceInvitations.email, address), isNull(workspaceInvitations.acceptedAt), isNull(workspaceInvitations.revokedAt)))
      .orderBy(asc(workspaceInvitations.createdAt))
      .for('update');
    const joined: string[] = [];
    for (const invitation of open) {
      await tx.update(workspaceInvitations).set({acceptedAt: now}).where(eq(workspaceInvitations.id, invitation.id));
      const [added] = await tx
        .insert(memberships)
        .values({id: newId(), workspaceId: invitation.workspaceId, userId, role: invitation.role})
        .onConflictDoNothing()
        .returning({id: memberships.id});
      if (added) {
        const actor = userActor(user.name, userId);
        await recordWorkspaceEvent(tx, invitation.workspaceId, AUDIT_ACTION.invitationAccepted, actor, AUDIT_SUBJECT.invitation, invitation.id, null, invitation.role, now);
        joined.push(invitation.workspaceId);
      }
    }
    return joined;
  });
}

async function recordWorkspaceEvent(
  tx: AppDatabase,
  workspaceId: string,
  action: AuditAction,
  actor: Actor,
  subjectKind: AuditSubject,
  subjectId: string,
  fromValue: string | null,
  toValue: string | null,
  now: Date,
): Promise<void> {
  await tx.insert(auditEvents).values({id: newId(), workspaceId, occurredAt: now, ...actorColumns(actor), action, subjectKind, subjectId, fromValue, toValue});
}
