import {and, asc, desc, eq, gt, isNull, lte, sql} from 'drizzle-orm';
import {
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  DEFAULT_WORKSPACE_NAME,
  DEFAULT_WORKSPACE_SLUG,
  INVITATION_DAYS,
  MEMBER_ROLE,
  PLAN,
  WORKSPACE_CREATE_RATE_LIMIT,
  WORKSPACE_CREATE_RATE_WINDOW_MS,
  WORKSPACE_CREATE_UNKNOWN_ADDRESS,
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
import {ForbiddenError, NotFoundError, RateLimitedError, ValidationError, isUniqueViolation} from './errors';
import {atMost, requiredText, validEmail, validRole} from './validation';
import {INVITATIONS_NEED_COGNITO, areInvitationsOn} from '@/lib/invitations-mode';
import {createRateLimiter, rateLimitKey} from '@/lib/rate-limit';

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
 * Admin renames the workspace and invites people by email. An email an Admin types is not proof of who owns it, so an
 * invitation becomes a membership only for an account whose email an identity provider verified ([82]: Cognito), never
 * at a password sign-in, and inviting needs Cognito sign-in. Invitations expire after INVITATION_DAYS. Every change is
 * an audit event. [111] Someone new with Cognito starts their own workspace, so creating one is rate limited.
 */

/** A workspace as its member sees it in the switcher. */
export type MyWorkspace = {id: string; name: string; role: MemberRole};
/** An invitation, as Settings › Workspace lists it (Admins only: it holds an email). It expires at `expiresAt`. */
export type InvitationView = {
  id: string;
  email: string;
  role: MemberRole;
  invitedBy: string | null;
  createdAt: Date;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
};

const ALREADY_MEMBER = 'This person is already a member of the workspace';
const ALREADY_INVITED = 'This email already has an open invitation to the workspace';
const NOT_A_MEMBER = 'Workspace not found';
const INVITATION_NOT_FOUND = 'Invitation not found';
const DAY_MS = 86_400_000;
const INVITATION_MS = INVITATION_DAYS * DAY_MS;
/** Anything but a-z and 0-9 becomes one dash in a slug. */
const SLUG_SEPARATORS = /[^a-z0-9]+/g;
const SLUG_EDGE_DASHES = /^-+|-+$/g;
const SLUG_SUFFIX_LENGTH = 8;
/** [111] Line breaks and other control characters: a name is one line of plain text. */
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/;
const TOO_MANY_WORKSPACES = 'Too many workspaces were started from here in the last hour. Please try again later.';

/** A workspace's name: required, one line, at most WORKSPACE_NAME_MAX_LENGTH characters. */
export function workspaceName(value: unknown): string {
  const name = atMost(requiredText(value, 'name'), WORKSPACE_NAME_MAX_LENGTH, 'name');
  if (CONTROL_CHARACTERS.test(name)) {
    throw new ValidationError('The name must be one line of text');
  }
  return name;
}

const allowCreationBy = createRateLimiter(WORKSPACE_CREATE_RATE_LIMIT, WORKSPACE_CREATE_RATE_WINDOW_MS);
const allowCreationFrom = createRateLimiter(WORKSPACE_CREATE_RATE_LIMIT, WORKSPACE_CREATE_RATE_WINDOW_MS);

/**
 * [111] Counts one workspace creation by this person and from this visitor address (the last X-Forwarded-For entry; an
 * IPv6 /64 counts as one), and refuses it (429) past WORKSPACE_CREATE_RATE_LIMIT of either in the window, so sign-ups
 * cannot make workspaces in bulk. Requests whose address cannot be read share one count. Kept in this server's memory.
 */
export function countWorkspaceCreation(userId: string, visitor: string | null, now = new Date()): void {
  const counts = [allowCreationBy(userId, now.getTime()), allowCreationFrom(visitor ? rateLimitKey(visitor) : WORKSPACE_CREATE_UNKNOWN_ADDRESS, now.getTime())];
  const refused = counts.filter((count) => !count.isAllowed);
  if (refused.length > 0) {
    console.warn('Workspace creation refused: rate limited', {userId});
    throw new RateLimitedError(TOO_MANY_WORKSPACES, Math.max(...refused.map((count) => count.retryAfterSeconds)));
  }
}

/** The slug a name gives: lower case, a-z and 0-9 with dashes between. A name with neither gets a fixed word. */
function slugFor(name: string): string {
  const slug = name.toLowerCase().replace(SLUG_SEPARATORS, '-').replace(SLUG_EDGE_DASHES, '');
  return slug === '' ? WORKSPACE_SLUG_FALLBACK : slug;
}

/**
 * Creates a workspace with the person as its Admin, and makes it their last-used one, so they land in it. With a
 * `creationKey` (the request's Idempotency-Key) it runs at most once per person and key: a repeat answers with the
 * workspace the first run made, wherever the person's session is now.
 */
export async function createWorkspace(db: AppDatabase, userId: string, name: unknown, creationKey: string | null = null, now = new Date()): Promise<MyWorkspace> {
  const cleanName = workspaceName(name);
  return db.transaction(async (tx) => {
    const [user] = await tx.select({name: users.name}).from(users).where(eq(users.id, userId));
    if (!user) {
      throw new ForbiddenError('Sign in to create a workspace');
    }
    if (creationKey !== null) {
      // Two runs with the same key at the same moment: the second waits here, then finds the first one's workspace.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`workspace-create:${userId}:${creationKey}`}))`);
      const [earlier] = await tx
        .select({id: workspaces.id, name: workspaces.name, role: memberships.role})
        .from(workspaces)
        .innerJoin(memberships, and(eq(memberships.workspaceId, workspaces.id), eq(memberships.userId, userId)))
        .where(and(eq(workspaces.createdByUserId, userId), eq(workspaces.creationKey, creationKey)));
      if (earlier) {
        return earlier;
      }
    }
    const id = newId();
    const base = slugFor(cleanName);
    // [83] A new workspace starts on the free plan.
    const row = {id, name: cleanName, createdByUserId: userId, creationKey, plan: PLAN.free};
    const [inserted] = await tx.insert(workspaces).values({...row, slug: base}).onConflictDoNothing({target: workspaces.slug}).returning({id: workspaces.id});
    if (!inserted) {
      // The slug is taken: a short random part keeps it unique without asking the person for another name.
      await tx.insert(workspaces).values({...row, slug: `${base}-${newId().slice(0, SLUG_SUFFIX_LENGTH)}`});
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

/** When an invitation made at `createdAt` expires. */
const expiryOf = (createdAt: Date) => new Date(createdAt.getTime() + INVITATION_MS);
/** The time before which an invitation made then has expired. */
const expiredBefore = (now: Date) => new Date(now.getTime() - INVITATION_MS);
const isOpen = () => and(isNull(workspaceInvitations.acceptedAt), isNull(workspaceInvitations.revokedAt));

/**
 * An Admin invites an email with a role. It always leaves an invitation, whether or not the email has an account, and
 * the answer is the same either way and names no one, so it tells nothing about who has an account. The invitation
 * becomes a membership only when an account with that email, verified by the identity provider, signs in. An expired
 * invitation to the same email is closed first, as a revoke.
 */
export async function inviteMember(db: AppDatabase, workspaceId: string, input: {email?: unknown; role?: unknown}, actor: Actor, now = new Date()): Promise<string> {
  if (!areInvitationsOn()) {
    throw new ValidationError(INVITATIONS_NEED_COGNITO);
  }
  const email = validEmail(input.email);
  const role = validRole(input.role);
  return db.transaction(async (tx) => {
    const [member] = await tx
      .select({id: memberships.id})
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(memberships.workspaceId, workspaceId), eq(users.email, email)));
    if (member) {
      // Only someone the Admin already sees in this workspace's members.
      throw new ValidationError(ALREADY_MEMBER);
    }
    const expired = await tx
      .update(workspaceInvitations)
      .set({revokedAt: now})
      .where(and(eq(workspaceInvitations.workspaceId, workspaceId), eq(workspaceInvitations.email, email), isOpen(), lte(workspaceInvitations.createdAt, expiredBefore(now))))
      .returning({id: workspaceInvitations.id, role: workspaceInvitations.role});
    for (const old of expired) {
      await recordWorkspaceEvent(tx, workspaceId, AUDIT_ACTION.invitationRevoked, actor, AUDIT_SUBJECT.invitation, old.id, old.role, null, now);
    }
    const invitationId = newId();
    try {
      await tx.insert(workspaceInvitations).values({id: invitationId, workspaceId, email, role, invitedByUserId: actor.userId ?? null, createdAt: now});
    } catch (error) {
      throw isUniqueViolation(error) ? new ValidationError(ALREADY_INVITED) : error;
    }
    await recordWorkspaceEvent(tx, workspaceId, AUDIT_ACTION.invitationCreated, actor, AUDIT_SUBJECT.invitation, invitationId, null, role, now);
    return invitationId;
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

/** The workspace's invitations neither accepted nor revoked, newest first; an expired one is listed with its expiry. */
export async function listInvitations(db: AppDatabase, workspaceId: string): Promise<InvitationView[]> {
  const rows = await db
    .select(invitationColumns)
    .from(workspaceInvitations)
    .leftJoin(users, eq(users.id, workspaceInvitations.invitedByUserId))
    .where(and(eq(workspaceInvitations.workspaceId, workspaceId), isOpen()))
    .orderBy(desc(workspaceInvitations.createdAt), asc(workspaceInvitations.id));
  return rows.map((row) => ({...row, expiresAt: expiryOf(row.createdAt)}));
}

/** One invitation of the workspace, open or not, with when it expires and when it was accepted or revoked. */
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
  return {...row, expiresAt: expiryOf(row.createdAt)};
}

/** An Admin revokes an invitation: it can never be accepted. Revoking it again changes nothing; an accepted one cannot be. */
export async function revokeInvitation(db: AppDatabase, workspaceId: string, invitationId: string, actor: Actor, now = new Date()): Promise<void> {
  await db.transaction(async (tx) => {
    const invitation = await getInvitation(tx, workspaceId, invitationId);
    if (invitation.acceptedAt) {
      throw new ValidationError('This invitation was already accepted: remove the member in Settings › Users instead');
    }
    const [revoked] = await tx
      .update(workspaceInvitations)
      .set({revokedAt: now})
      .where(and(eq(workspaceInvitations.id, invitationId), isOpen()))
      .returning({id: workspaceInvitations.id});
    if (revoked) {
      await recordWorkspaceEvent(tx, workspaceId, AUDIT_ACTION.invitationRevoked, actor, AUDIT_SUBJECT.invitation, invitationId, invitation.role, null, now);
    }
  });
}

/**
 * Turns the open, unexpired invitations for this email into memberships. [82]'s sign-in callback calls it with the
 * email Cognito verified, after setting the account's `email_verified_at`; password sign-in never calls it. Only the
 * account whose own email it is, with that email verified, can accept; any other pair accepts nothing. A revoked or
 * expired invitation never becomes a membership. Every accepted invitation is an audit event. Returns the workspaces joined.
 */
export async function acceptPendingInvitations(db: AppDatabase, userId: string, email: string, now = new Date()): Promise<string[]> {
  const address = email.trim().toLowerCase();
  return db.transaction(async (tx) => {
    const [user] = await tx.select({name: users.name, email: users.email, emailVerifiedAt: users.emailVerifiedAt}).from(users).where(eq(users.id, userId));
    if (!user || user.email !== address || !user.emailVerifiedAt) {
      return [];
    }
    const open = await tx
      .select({id: workspaceInvitations.id, workspaceId: workspaceInvitations.workspaceId, role: workspaceInvitations.role})
      .from(workspaceInvitations)
      .where(and(eq(workspaceInvitations.email, address), isOpen(), gt(workspaceInvitations.createdAt, expiredBefore(now))))
      .orderBy(asc(workspaceInvitations.createdAt))
      .for('update');
    const actor = userActor(user.name, userId);
    const joined: string[] = [];
    for (const invitation of open) {
      await tx.update(workspaceInvitations).set({acceptedAt: now}).where(eq(workspaceInvitations.id, invitation.id));
      const [added] = await tx
        .insert(memberships)
        .values({id: newId(), workspaceId: invitation.workspaceId, userId, role: invitation.role})
        .onConflictDoNothing()
        .returning({id: memberships.id});
      await recordWorkspaceEvent(tx, invitation.workspaceId, AUDIT_ACTION.invitationAccepted, actor, AUDIT_SUBJECT.invitation, invitation.id, null, invitation.role, now);
      if (added) {
        joined.push(invitation.workspaceId);
      }
    }
    return joined;
  });
}

/**
 * When a membership is made another way (an Admin adds the person in Settings › Users), the open invitations for that
 * email in that workspace are done: each is marked accepted, with its audit event, so none stays pending.
 */
export async function closeInvitationsFor(tx: AppDatabase, workspaceId: string, email: string, actor: Actor, now = new Date()): Promise<void> {
  const closed = await tx
    .update(workspaceInvitations)
    .set({acceptedAt: now})
    .where(and(eq(workspaceInvitations.workspaceId, workspaceId), eq(workspaceInvitations.email, email), isOpen()))
    .returning({id: workspaceInvitations.id, role: workspaceInvitations.role});
  for (const invitation of closed) {
    await recordWorkspaceEvent(tx, workspaceId, AUDIT_ACTION.invitationAccepted, actor, AUDIT_SUBJECT.invitation, invitation.id, null, invitation.role, now);
  }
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
