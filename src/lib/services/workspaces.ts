import {domainToASCII} from 'node:url';
import {and, asc, count, desc, eq, gt, isNotNull, isNull, lte, min, sql, type SQL} from 'drizzle-orm';
import {alias} from 'drizzle-orm/pg-core';
import {
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  AUTH_PROVIDER,
  DEFAULT_WORKSPACE_NAME,
  DEFAULT_WORKSPACE_SLUG,
  EXTERNAL_SIGN_IN_PASSWORD_HASH,
  INVITATION_DAYS,
  INVITATION_RATE_LIMIT,
  INVITATION_RATE_WINDOW_MS,
  MEMBER_ROLE,
  MS_PER_SECOND,
  NEVER_DONE_TIME,
  PLAN,
  WORKSPACE_CREATE_RATE_LIMIT,
  WORKSPACE_CREATE_RATE_LIMIT_TOTAL,
  WORKSPACE_CREATE_RATE_WINDOW_MS,
  WORKSPACE_CREATE_UNKNOWN_ADDRESS,
  WORKSPACE_SIGN_UP_LOCK,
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
import {validEmail, validRole} from './validation';
import {INVITATIONS_NEED_COGNITO, areInvitationsOn} from '@/lib/invitations-mode';
import {createRateLimiter, rateLimitKey} from '@/lib/rate-limit';
import {workspaceNameProblem} from '@/lib/workspace-name';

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

/** [110] Every workspace's id, oldest first: the daily job's operator call works through them one at a time. */
export async function listWorkspaceIds(db: AppDatabase): Promise<string[]> {
  const rows = await db.select({id: workspaces.id}).from(workspaces).orderBy(asc(workspaces.createdAt), asc(workspaces.id));
  return rows.map((row) => row.id);
}

/**
 * [110] Every workspace's id for a daily job call that a deadline may cut short: the workspace whose least recent time
 * in `times` (rows of `workspace_id` and `done_at`, one per source) is oldest goes first. A null `done_at` (never done)
 * counts as the oldest of all. A workspace with no rows makes no outbound call: it goes first with `isEmptyFirst`, else
 * last. Ties go oldest workspace first. Each call's work inside a workspace goes stalest first too, so the next call
 * continues where one stopped.
 */
export async function listWorkspaceIdsStalestFirst(db: AppDatabase, times: SQL, {isEmptyFirst}: {isEmptyFirst: boolean}): Promise<string[]> {
  const stalest = sql`(select min(coalesce(times.done_at, ${NEVER_DONE_TIME})) from (${times}) as times where times.workspace_id = ${workspaces.id})`;
  const order = isEmptyFirst ? sql`${stalest} asc nulls first` : sql`${stalest} asc nulls last`;
  const rows = await db.select({id: workspaces.id}).from(workspaces).orderBy(order, asc(workspaces.createdAt), asc(workspaces.id));
  return rows.map((row) => row.id);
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
 * an audit event. [111] Someone new with Cognito starts their own workspace, so creating one is rate limited; and since
 * anyone can now be an Admin and invite any email, an invitation becomes a membership only when its invitee joins it.
 */

/** A workspace as its member sees it in the switcher. */
export type MyWorkspace = {id: string; name: string; role: MemberRole};
/**
 * [111] An open invitation, as its invitee is offered it: which workspace, as what, and who invited them: their name and
 * their email's domain (only when verified by Cognito, so a stranger cannot copy it from a domain they do not control;
 * anyone inviting with Cognito sign-in has one), both null when an API key did. Never an email address.
 */
export type MyInvitation = {id: string; workspaceName: string; role: MemberRole; invitedBy: string | null; inviterDomain: string | null};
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
const TOO_MANY_WORKSPACES = 'Too many workspaces were started from here in the last hour. Please try again later.';
const BUSY_STARTING_WORKSPACES = 'Many new workspaces were started in the last hour, so starting one is paused. Please try again later.';
const TOO_MANY_INVITATIONS = 'Too many invitations were sent in the last hour. Please try again later.';

/** A workspace's name, trimmed, by the one rule in `workspace-name.ts`; a 400 saying why when it is not one. */
export function workspaceName(value: unknown): string {
  const problem = workspaceNameProblem(value);
  if (problem) {
    throw new ValidationError(problem);
  }
  return (value as string).trim();
}

/** [111] Workspaces started from each visitor address, in this server's memory: addresses are never stored. */
const allowCreationFrom = createRateLimiter(WORKSPACE_CREATE_RATE_LIMIT, WORKSPACE_CREATE_RATE_WINDOW_MS);

/**
 * [111] Called just before a workspace is made, so only workspaces actually made count (a refused name or a repeated
 * request costs nothing). Refuses it (429) when, in the last window, this is a sign-up (`isSignUp`: someone in no
 * workspace) and everyone together made WORKSPACE_CREATE_RATE_LIMIT_TOTAL (bulk sign-up; as [91], everyone's count comes
 * first), or this person made WORKSPACE_CREATE_RATE_LIMIT: both counted from the workspaces themselves, so every server
 * copy shares them. Sign-ups take turns from the count to the end of the transaction, so a burst never counts past the
 * cap; people already in a workspace never wait for that. Then it counts the workspace against the visitor's address
 * (the last X-Forwarded-For entry; an IPv6 /64 counts as one; requests whose address cannot be read share one count),
 * up to WORKSPACE_CREATE_RATE_LIMIT.
 */
async function refuseTooManyWorkspaces(tx: AppDatabase, userId: string, visitor: string | null, now: Date, isSignUp: boolean): Promise<void> {
  if (isSignUp) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${WORKSPACE_SIGN_UP_LOCK}))`);
    const everyone = await madeInWindow(tx, now);
    if (everyone.made >= WORKSPACE_CREATE_RATE_LIMIT_TOTAL) {
      throw refusedCreation(userId, BUSY_STARTING_WORKSPACES, everyone.retryAfterSeconds);
    }
  }
  const theirs = await madeInWindow(tx, now, eq(workspaces.createdByUserId, userId));
  if (theirs.made >= WORKSPACE_CREATE_RATE_LIMIT) {
    throw refusedCreation(userId, TOO_MANY_WORKSPACES, theirs.retryAfterSeconds);
  }
  const fromAddress = allowCreationFrom(visitor ? rateLimitKey(visitor) : WORKSPACE_CREATE_UNKNOWN_ADDRESS, now.getTime());
  if (!fromAddress.isAllowed) {
    throw refusedCreation(userId, TOO_MANY_WORKSPACES, fromAddress.retryAfterSeconds);
  }
}

/** A 429 for a refused workspace creation, logged by the person's id only. */
function refusedCreation(userId: string, message: string, retryAfterSeconds: number): RateLimitedError {
  console.warn('Workspace creation refused: rate limited', {userId});
  return new RateLimitedError(message, retryAfterSeconds);
}

/** How many workspaces (all, or `whose`) were made in the window before `now`, and the seconds until the first of them leaves it. */
async function madeInWindow(tx: AppDatabase, now: Date, whose?: SQL): Promise<{made: number; retryAfterSeconds: number}> {
  const [row] = await tx
    .select({made: count(), oldest: min(workspaces.createdAt)})
    .from(workspaces)
    .where(and(gt(workspaces.createdAt, new Date(now.getTime() - WORKSPACE_CREATE_RATE_WINDOW_MS)), whose));
  return {made: row.made, retryAfterSeconds: secondsUntilLeaving(row.oldest, now, WORKSPACE_CREATE_RATE_WINDOW_MS)};
}

/** Seconds (at least 1) until something made at `oldest` leaves a window of `windowMs` before `now`. */
function secondsUntilLeaving(oldest: Date | null, now: Date, windowMs: number): number {
  const leavesAt = (oldest ?? now).getTime() + windowMs;
  return Math.max(1, Math.ceil((leavesAt - now.getTime()) / MS_PER_SECOND));
}

/** The slug a name gives: lower case, a-z and 0-9 with dashes between. A name with neither gets a fixed word. */
function slugFor(name: string): string {
  const slug = name.toLowerCase().replace(SLUG_SEPARATORS, '-').replace(SLUG_EDGE_DASHES, '');
  return slug === '' ? WORKSPACE_SLUG_FALLBACK : slug;
}

/**
 * Creates a workspace with the person as its Admin, and makes it their last-used one, so they land in it. With a
 * `creationKey` (the request's Idempotency-Key) it runs at most once per person and key: a repeat answers with the
 * workspace the first run made, wherever the person's session is now. [111] Within the rate limit, for the person and
 * for `visitor` (their address, when known), with every auth provider. Someone in no workspace who starts one signs
 * up: the cap on sign-ups applies, and it records their sign-up.
 */
export async function createWorkspace(
  db: AppDatabase,
  userId: string,
  name: unknown,
  creationKey: string | null = null,
  now = new Date(),
  visitor: string | null = null,
): Promise<MyWorkspace> {
  const cleanName = workspaceName(name);
  return db.transaction(async (tx) => {
    const user = await lockedPerson(tx, userId);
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
    const isSignUp = await isInNoWorkspace(tx, userId);
    await refuseTooManyWorkspaces(tx, userId, visitor, now, isSignUp);
    const id = newId();
    const base = slugFor(cleanName);
    // [83] A new workspace starts on the free plan.
    const row = {id, name: cleanName, createdByUserId: userId, creationKey, plan: PLAN.free, createdAt: now};
    const [inserted] = await tx.insert(workspaces).values({...row, slug: base}).onConflictDoNothing({target: workspaces.slug}).returning({id: workspaces.id});
    if (!inserted) {
      // The slug is taken: a short random part keeps it unique without asking the person for another name.
      await tx.insert(workspaces).values({...row, slug: `${base}-${newId().slice(0, SLUG_SUFFIX_LENGTH)}`});
    }
    await tx.insert(memberships).values({id: newId(), workspaceId: id, userId, role: MEMBER_ROLE.admin, lastUsedAt: now});
    await recordWorkspaceEvent(tx, id, AUDIT_ACTION.workspaceCreated, userActor(user.name, userId), AUDIT_SUBJECT.workspace, id, null, cleanName, now);
    if (isSignUp) {
      await recordSignUpOnce(tx, id, userId, user, now);
    }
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
 * becomes a membership only when an account with that email, verified by the identity provider, joins it. An expired
 * invitation to the same email is closed first, as a revoke. [111] Within the inviter's rate limit.
 */
export async function inviteMember(db: AppDatabase, workspaceId: string, input: {email?: unknown; role?: unknown}, actor: Actor, now = new Date()): Promise<string> {
  if (!areInvitationsOn()) {
    throw new ValidationError(INVITATIONS_NEED_COGNITO);
  }
  const email = validEmail(input.email);
  const role = validRole(input.role);
  return db.transaction(async (tx) => {
    await refuseTooManyInvitations(tx, workspaceId, actor, now);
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

/**
 * [111] Anyone can sign up and invite, so the inviter may send INVITATION_RATE_LIMIT invitations per window, in all their
 * workspaces together, counted from the invitations themselves (only those made: a refused one is never stored). An
 * API key, which is no person, counts with the other keys of its workspace. Each inviter's invitations take turns here,
 * so a burst never counts past the limit. Refused: a 429, logged by ids only.
 */
async function refuseTooManyInvitations(tx: AppDatabase, workspaceId: string, actor: Actor, now: Date): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`invitations:${actor.userId ?? workspaceId}`}))`);
  const sentBy = actor.userId
    ? eq(workspaceInvitations.invitedByUserId, actor.userId)
    : and(isNull(workspaceInvitations.invitedByUserId), eq(workspaceInvitations.workspaceId, workspaceId));
  const [row] = await tx
    .select({sent: count(), oldest: min(workspaceInvitations.createdAt)})
    .from(workspaceInvitations)
    .where(and(gt(workspaceInvitations.createdAt, new Date(now.getTime() - INVITATION_RATE_WINDOW_MS)), sentBy));
  if (row.sent >= INVITATION_RATE_LIMIT) {
    console.warn('Invitation refused: rate limited', {userId: actor.userId ?? null, workspaceId});
    throw new RateLimitedError(TOO_MANY_INVITATIONS, secondsUntilLeaving(row.oldest, now, INVITATION_RATE_WINDOW_MS));
  }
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

const inviters = alias(users, 'inviters');

/**
 * [111] Every open, unexpired invitation to this person's own email, newest first (so a stranger's older ones never push
 * a new one out of sight): only with invitations on, and only once an identity provider verified the email, since
 * before that it proves nothing about who reads them. Each names the workspace, the role, the inviter's name and their
 * email's domain, only once an identity provider verified that email (worked out in the query, so the inviter's address
 * never leaves the database), never who else is in it.
 */
export async function listMyInvitations(db: AppDatabase, userId: string, now = new Date()): Promise<MyInvitation[]> {
  if (!areInvitationsOn()) {
    return [];
  }
  const rows = await db
    .select({
      id: workspaceInvitations.id,
      workspaceName: workspaces.name,
      role: workspaceInvitations.role,
      invitedBy: inviters.name,
      inviterDomain: sql<string | null>`case when ${inviters.emailVerifiedAt} is not null then split_part(${inviters.email}, '@', 2) end`,
    })
    .from(workspaceInvitations)
    .innerJoin(workspaces, eq(workspaces.id, workspaceInvitations.workspaceId))
    .innerJoin(users, eq(users.email, workspaceInvitations.email))
    .leftJoin(inviters, eq(inviters.id, workspaceInvitations.invitedByUserId))
    .where(and(eq(users.id, userId), isNotNull(users.emailVerifiedAt), isOpen(), gt(workspaceInvitations.createdAt, expiredBefore(now))))
    .orderBy(desc(workspaceInvitations.createdAt), desc(workspaceInvitations.id));
  return rows.map((row) => ({...row, inviterDomain: asciiDomain(row.inviterDomain)}));
}

/**
 * [111] A domain as browsers show it: in ASCII and lower case, so a look-alike letter (a Greek "ο" for an "o") shows as
 * `xn--…` instead of passing for the real domain; none when it cannot be written that way.
 */
function asciiDomain(domain: string | null): string | null {
  return domain ? domainToASCII(domain) || null : null;
}

/**
 * [111] The invitee joins one workspace by choosing its invitation (never on sign-in alone: anyone can sign up and invite
 * any email). Only an open, unexpired invitation to this account's own email, once an identity provider verified that
 * email, with invitations on; anything else (someone else's, used, revoked, expired or made up) is the same 404, so the
 * answer tells nothing. The membership becomes their last-used one, so they land in it; accepting is an audit event,
 * and so is their sign-up when it is their first workspace (`recordSignUpOnce`).
 */
export async function acceptInvitation(db: AppDatabase, userId: string, invitationId: string, now = new Date()): Promise<MyWorkspace> {
  if (!areInvitationsOn()) {
    throw new ValidationError(INVITATIONS_NEED_COGNITO);
  }
  return db.transaction(async (tx) => {
    const user = await lockedPerson(tx, userId);
    const [invitation] =
      user?.emailVerifiedAt && isUuid(invitationId)
        ? await tx
            .select({workspaceId: workspaceInvitations.workspaceId, role: workspaceInvitations.role})
            .from(workspaceInvitations)
            .where(and(eq(workspaceInvitations.id, invitationId), eq(workspaceInvitations.email, user.email), isOpen(), gt(workspaceInvitations.createdAt, expiredBefore(now))))
            .for('update')
        : [];
    if (!invitation) {
      throw new NotFoundError(INVITATION_NOT_FOUND);
    }
    await tx.update(workspaceInvitations).set({acceptedAt: now}).where(eq(workspaceInvitations.id, invitationId));
    const isFirstWorkspace = await isInNoWorkspace(tx, userId);
    await tx.insert(memberships).values({id: newId(), workspaceId: invitation.workspaceId, userId, role: invitation.role}).onConflictDoNothing();
    const [joined] = await tx
      .update(memberships)
      .set({lastUsedAt: now})
      .where(and(eq(memberships.workspaceId, invitation.workspaceId), eq(memberships.userId, userId)))
      .returning({role: memberships.role});
    await recordWorkspaceEvent(tx, invitation.workspaceId, AUDIT_ACTION.invitationAccepted, userActor(user.name, userId), AUDIT_SUBJECT.invitation, invitationId, null, invitation.role, now);
    if (isFirstWorkspace) {
      await recordSignUpOnce(tx, invitation.workspaceId, userId, user, now);
    }
    const {name} = await getWorkspace(tx, invitation.workspaceId);
    return {id: invitation.workspaceId, name, role: joined.role};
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

/**
 * [111] The person, with their row locked until the transaction ends, so two first workspaces entered at once (Join in
 * one tab, Create in another) wait for each other and record one sign-up. `isSelfMade`: a Cognito sign-in made the
 * account (its password hash is the external sign-in marker, which only that sign-up writes and no password matches).
 */
async function lockedPerson(tx: AppDatabase, userId: string) {
  const [person] = await tx
    .select({
      name: users.name,
      email: users.email,
      emailVerifiedAt: users.emailVerifiedAt,
      isSelfMade: sql<boolean>`${users.passwordHash} = ${EXTERNAL_SIGN_IN_PASSWORD_HASH}`,
    })
    .from(users)
    .where(eq(users.id, userId))
    .for('no key update');
  return person;
}

async function isInNoWorkspace(tx: AppDatabase, userId: string): Promise<boolean> {
  const [membership] = await tx.select({id: memberships.id}).from(memberships).where(eq(memberships.userId, userId)).limit(1);
  return !membership;
}

/**
 * [111] Records the person's sign-up in the first workspace they enter themselves (Join, or Create during sign-in), in
 * the sign-in that made their account or a later one: the `user.signed_up` event [82] records, with the same fields.
 * Once per person (none recorded yet, in any workspace: leaving every workspace and starting again is no new sign-up),
 * and only for an account a Cognito sign-in made, not one an Admin added that Cognito later linked by email.
 */
async function recordSignUpOnce(tx: AppDatabase, workspaceId: string, userId: string, person: {name: string; isSelfMade: boolean}, now: Date): Promise<void> {
  if (!person.isSelfMade) {
    return;
  }
  const [earlier] = await tx
    .select({id: auditEvents.id})
    .from(auditEvents)
    .where(and(eq(auditEvents.action, AUDIT_ACTION.userSignedUp), eq(auditEvents.subjectKind, AUDIT_SUBJECT.user), eq(auditEvents.subjectId, userId)))
    .limit(1);
  if (!earlier) {
    await recordWorkspaceEvent(tx, workspaceId, AUDIT_ACTION.userSignedUp, userActor(person.name, userId), AUDIT_SUBJECT.user, userId, null, AUTH_PROVIDER.cognito, now);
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
