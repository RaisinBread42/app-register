import {randomBytes, randomInt} from 'node:crypto';
import {and, desc, eq, gt, isNotNull, isNull} from 'drizzle-orm';
import {
  AGENT_CODE_ALPHABET,
  AGENT_CODE_GROUP,
  AGENT_CONNECTION_STATUS,
  AGENT_DECISION,
  AGENT_DECISIONS,
  AGENT_DEFAULT_NAME,
  AGENT_NAME_MAX_LENGTH,
  AGENT_PICKUP_STATUS,
  AGENT_POLL_SECONDS,
  AGENT_REQUEST_MINUTES,
  AGENT_SESSION_MINUTES,
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  MEMBER_ROLE,
  SESSION_TOKEN_PREFIX,
  type AgentPickupStatus,
  type MemberRole,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {agentConnections, auditEvents, memberships, userSessions, users, workspaces} from '@/lib/db/schema';
import {sha256Hex} from '@/lib/hash';
import {actorColumns, type Actor} from './actor';
import {ForbiddenError, NotFoundError, ValidationError} from './errors';

/**
 * [59] Connecting an AI agent without a key in the chat. The agent asks for a connection (no token needed) and gets a
 * short code to show its user, plus a poll secret it keeps. The user opens the approval page signed in, checks the
 * code, and approves or denies. The agent then picks up, once, a session that acts as that user for
 * AGENT_SESSION_MINUTES, with fewer rights than the user (no deletes, nothing Admin only). Only hashes of the poll
 * secret and the session token are kept. Approving, and revoking an agent's session, are audit events.
 * Sign-in can change (AWS Cognito): approval only needs a signed-in user, and the agent's session is App Register's own.
 */

const MINUTE_MS = 60_000;
const TOKEN_BYTES = 32;
const TOKEN_ENCODING = 'base64url';
const CODE_SEPARATOR = '-';
/** The code a user may type or paste: its letters in any case, with or without the dash and spaces. */
const CODE_INPUT = /^[A-Za-z0-9]{8}$/;

export type AgentRequestStart = {userCode: string; pollToken: string; expiresAt: Date; pollIntervalSeconds: number};
/**
 * `isAnsweredByYou`: false while it waits, and when someone else answered it (they may have taken the agent).
 * `workspaceName`: [81] the workspace you approved it for (or denied it in); null until you answered it, and always null
 * for a request someone else answered.
 */
export type AgentRequestView = {userCode: string; agentName: string; status: AgentPickupStatus; expiresAt: Date; isAnsweredByYou: boolean; workspaceName: string | null};
export type AgentPickup = {status: AgentPickupStatus; token?: string; expiresAt?: Date};
export type AgentSessionView = {id: string; agentName: string; userId: string; userName: string; startedAt: Date; expiresAt: Date};
type Viewer = {userId: string; role: MemberRole};
type AgentConnectionRow = typeof agentConnections.$inferSelect;

function newUserCode(): string {
  const letters = Array.from({length: AGENT_CODE_GROUP * 2}, () => AGENT_CODE_ALPHABET[randomInt(AGENT_CODE_ALPHABET.length)]).join('');
  return `${letters.slice(0, AGENT_CODE_GROUP)}${CODE_SEPARATOR}${letters.slice(AGENT_CODE_GROUP)}`;
}

/** The code as stored ("BCDF-2345"), from what a user typed, or null when it cannot be one. */
function normalisedCode(value: unknown): string | null {
  const compact = typeof value === 'string' ? value.replace(/[\s-]/g, '') : '';
  if (!CODE_INPUT.test(compact)) {
    return null;
  }
  const upper = compact.toUpperCase();
  return `${upper.slice(0, AGENT_CODE_GROUP)}${CODE_SEPARATOR}${upper.slice(AGENT_CODE_GROUP)}`;
}

function agentName(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text === '') {
    return AGENT_DEFAULT_NAME;
  }
  if (text.length > AGENT_NAME_MAX_LENGTH || /[\u0000-\u001f\u007f-\u009f]/.test(text)) {
    throw new ValidationError(`agentName: at most ${AGENT_NAME_MAX_LENGTH} characters, no control characters`);
  }
  return text;
}

const isExpired = (row: {expiresAt: Date}, now: Date) => row.expiresAt.getTime() <= now.getTime();

/** What a request is now: one still waiting, or approved but never collected, has expired once its time is up. */
function currentStatus(row: AgentConnectionRow, now: Date): AgentPickupStatus {
  const isOpen = row.status === AGENT_CONNECTION_STATUS.pending || row.status === AGENT_CONNECTION_STATUS.approved;
  return isOpen && isExpired(row, now) ? AGENT_PICKUP_STATUS.expired : row.status;
}

async function requestView(db: AppDatabase, row: AgentConnectionRow, viewer: {userId: string}, now: Date): Promise<AgentRequestView> {
  const isAnsweredByYou = row.userId === viewer.userId;
  const [workspace] = isAnsweredByYou && row.workspaceId ? await db.select({name: workspaces.name}).from(workspaces).where(eq(workspaces.id, row.workspaceId)) : [];
  return {userCode: row.userCode, agentName: row.agentName, status: currentStatus(row, now), expiresAt: row.expiresAt, isAnsweredByYou, workspaceName: workspace?.name ?? null};
}

/** An agent asks to connect. No token needed: nothing happens until a signed-in user approves the code. */
export async function startAgentRequest(db: AppDatabase, input: {agentName?: unknown}, now = new Date()): Promise<AgentRequestStart> {
  const name = agentName(input.agentName);
  const pollToken = randomBytes(TOKEN_BYTES).toString(TOKEN_ENCODING);
  const expiresAt = new Date(now.getTime() + AGENT_REQUEST_MINUTES * MINUTE_MS);
  const userCode = newUserCode();
  await db.insert(agentConnections).values({id: newId(), userCode, pollTokenHash: sha256Hex(pollToken), agentName: name, expiresAt});
  return {userCode, pollToken, expiresAt, pollIntervalSeconds: AGENT_POLL_SECONDS};
}

async function findByCode(db: AppDatabase, code: unknown) {
  const userCode = normalisedCode(code);
  const [row] = userCode ? await db.select().from(agentConnections).where(eq(agentConnections.userCode, userCode)) : [];
  if (!row) {
    throw new NotFoundError('No agent request has that code: check it, or ask the agent to start again');
  }
  return row;
}

/** What the approval page shows a signed-in user for a code, and whether they are the one who answered it. */
export async function getAgentRequest(db: AppDatabase, code: unknown, viewer: {userId: string}, now = new Date()): Promise<AgentRequestView> {
  return requestView(db, await findByCode(db, code), viewer, now);
}

/**
 * [81] The workspace an answer binds the request to: the one the user chose (`input.workspaceId`), else the session's.
 * The user must be a member of it; any other id is a 404 that never says whether it exists.
 */
async function chosenWorkspace(db: AppDatabase, sessionWorkspaceId: string, userId: string, chosen: unknown): Promise<string> {
  if (chosen === undefined || chosen === null || chosen === sessionWorkspaceId) {
    return sessionWorkspaceId;
  }
  const [membership] =
    typeof chosen === 'string' && isUuid(chosen)
      ? await db.select({id: memberships.id}).from(memberships).where(and(eq(memberships.workspaceId, chosen), eq(memberships.userId, userId)))
      : [];
  if (!membership) {
    throw new NotFoundError('Workspace not found');
  }
  return chosen as string;
}

/**
 * The signed-in user approves or denies a pending request; approving binds it to one workspace of theirs (the session's,
 * or the one they chose: [81]) and is an audit event there. The agent then works in that workspace only.
 */
export async function decideAgentRequest(
  db: AppDatabase,
  sessionWorkspaceId: string,
  viewer: Viewer,
  code: unknown,
  input: {decision?: unknown; workspaceId?: unknown},
  actor: Actor,
  now = new Date(),
): Promise<AgentRequestView> {
  const decision = AGENT_DECISIONS.find((value) => value === input.decision);
  if (!decision) {
    throw new ValidationError(`decision: ${AGENT_DECISIONS.join(' or ')}`);
  }
  const workspaceId = await chosenWorkspace(db, sessionWorkspaceId, viewer.userId, input.workspaceId);
  const row = await findByCode(db, code);
  return db.transaction(async (tx) => {
    const status = decision === AGENT_DECISION.approve ? AGENT_CONNECTION_STATUS.approved : AGENT_CONNECTION_STATUS.denied;
    const [decided] = await tx
      .update(agentConnections)
      .set({status, workspaceId, userId: viewer.userId, decidedAt: now})
      .where(and(eq(agentConnections.id, row.id), eq(agentConnections.status, AGENT_CONNECTION_STATUS.pending), gt(agentConnections.expiresAt, now)))
      .returning();
    if (!decided) {
      // Read again now: a click at the same moment, or the agent's pickup, may have just answered or collected it.
      const [current] = await tx.select().from(agentConnections).where(eq(agentConnections.id, row.id));
      const answer = current.status === AGENT_CONNECTION_STATUS.delivered ? AGENT_CONNECTION_STATUS.approved : current.status;
      // Answering again the same way (a double click, a retry) is not an error.
      if (answer === status && current.userId === viewer.userId && current.workspaceId === workspaceId) {
        return requestView(tx, current, viewer, now);
      }
      throw new ValidationError(current.status === AGENT_CONNECTION_STATUS.pending ? 'This request has expired: ask the agent to start again' : 'This request was already answered');
    }
    if (status === AGENT_CONNECTION_STATUS.approved) {
      await tx.insert(auditEvents).values({
        id: newId(),
        workspaceId,
        occurredAt: now,
        ...actorColumns(actor),
        action: AUDIT_ACTION.agentApproved,
        subjectKind: AUDIT_SUBJECT.user,
        subjectId: viewer.userId,
        toValue: decided.agentName,
        note: `for ${AGENT_SESSION_MINUTES} minutes`,
      });
    }
    return requestView(tx, decided, viewer, now);
  });
}

/**
 * The agent asks for its session with its poll secret. Until the user answers it is told "pending"; after approval it
 * gets the session token exactly once; a denied, expired or already collected request gets no token.
 */
export async function pickUpAgentSession(db: AppDatabase, input: {pollToken?: unknown}, now = new Date()): Promise<AgentPickup> {
  const pollToken = typeof input.pollToken === 'string' ? input.pollToken : '';
  const [row] = pollToken ? await db.select().from(agentConnections).where(eq(agentConnections.pollTokenHash, sha256Hex(pollToken))) : [];
  if (!row) {
    throw new NotFoundError('Unknown request: start again');
  }
  if (row.status === AGENT_CONNECTION_STATUS.denied || row.status === AGENT_CONNECTION_STATUS.delivered) {
    return {status: row.status};
  }
  if (isExpired(row, now)) {
    return {status: AGENT_PICKUP_STATUS.expired};
  }
  if (row.status === AGENT_CONNECTION_STATUS.pending) {
    return {status: AGENT_PICKUP_STATUS.pending};
  }
  return db.transaction(async (tx) => {
    // Claimed once: two pickups at the same moment cannot both get a session.
    const [claimed] = await tx
      .update(agentConnections)
      .set({status: AGENT_CONNECTION_STATUS.delivered, deliveredAt: now})
      .where(and(eq(agentConnections.id, row.id), eq(agentConnections.status, AGENT_CONNECTION_STATUS.approved)))
      .returning();
    if (!claimed || !claimed.workspaceId || !claimed.userId) {
      return {status: AGENT_PICKUP_STATUS.delivered};
    }
    const token = `${SESSION_TOKEN_PREFIX}${randomBytes(TOKEN_BYTES).toString(TOKEN_ENCODING)}`;
    const expiresAt = new Date(now.getTime() + AGENT_SESSION_MINUTES * MINUTE_MS);
    const sessionId = newId();
    await tx.insert(userSessions).values({id: sessionId, workspaceId: claimed.workspaceId, userId: claimed.userId, tokenHash: sha256Hex(token), expiresAt, agentName: claimed.agentName});
    await tx.update(agentConnections).set({sessionId}).where(eq(agentConnections.id, claimed.id));
    return {status: AGENT_PICKUP_STATUS.approved, token, expiresAt};
  });
}

/** Agent sessions still running in the workspace: an Admin sees everyone's, a Member their own. */
export async function listAgentSessions(db: AppDatabase, workspaceId: string, viewer: Viewer, now = new Date()): Promise<AgentSessionView[]> {
  const rows = await db
    .select({id: userSessions.id, agentName: userSessions.agentName, userId: users.id, userName: users.name, startedAt: userSessions.createdAt, expiresAt: userSessions.expiresAt})
    .from(userSessions)
    .innerJoin(users, eq(users.id, userSessions.userId))
    .where(
      and(
        eq(userSessions.workspaceId, workspaceId),
        isNotNull(userSessions.agentName),
        isNull(userSessions.revokedAt),
        gt(userSessions.expiresAt, now),
        viewer.role === MEMBER_ROLE.admin ? undefined : eq(userSessions.userId, viewer.userId),
      ),
    )
    .orderBy(desc(userSessions.createdAt));
  return rows.map((row) => ({...row, agentName: row.agentName ?? AGENT_DEFAULT_NAME}));
}

/** Ends an agent's session at once: its own user, or an Admin, may. A repeat changes nothing. */
export async function revokeAgentSession(db: AppDatabase, workspaceId: string, viewer: Viewer, sessionId: string, actor: Actor, now = new Date()): Promise<void> {
  if (!isUuid(sessionId)) {
    throw new NotFoundError('Agent connection not found');
  }
  await db.transaction(async (tx) => {
    const [session] = await tx
      .select()
      .from(userSessions)
      .where(and(eq(userSessions.workspaceId, workspaceId), eq(userSessions.id, sessionId), isNotNull(userSessions.agentName)))
      .for('update');
    if (!session) {
      throw new NotFoundError('Agent connection not found');
    }
    if (viewer.role !== MEMBER_ROLE.admin && session.userId !== viewer.userId) {
      throw new ForbiddenError("Only the person who connected an agent, or an Admin, can disconnect it");
    }
    if (session.revokedAt) {
      return;
    }
    await tx.update(userSessions).set({revokedAt: now}).where(eq(userSessions.id, session.id));
    await tx.insert(auditEvents).values({
      id: newId(),
      workspaceId,
      occurredAt: now,
      ...actorColumns(actor),
      action: AUDIT_ACTION.agentRevoked,
      subjectKind: AUDIT_SUBJECT.user,
      subjectId: session.userId,
      fromValue: session.agentName,
    });
  });
}

/**
 * [85] Given by `handle()` to a route that is safe to repeat, which passes it to its service: the service calls it with
 * the transaction that saved a change, and only when it saved one. It records an AI agent's change; for anyone else it
 * does nothing.
 */
export type RecordChange = (tx: AppDatabase) => Promise<void>;

/**
 * Records one change an AI agent saved, in the transaction that saved it: the user via the agent, when, and the call
 * (method and path, never the query or the body). Many changes have no audit event of their own; an agent's always do.
 */
export async function recordAgentChange(db: AppDatabase, workspaceId: string, userId: string, actor: Actor, call: string, now = new Date()): Promise<void> {
  await db.insert(auditEvents).values({
    id: newId(),
    workspaceId,
    occurredAt: now,
    ...actorColumns(actor),
    action: AUDIT_ACTION.agentChanged,
    subjectKind: AUDIT_SUBJECT.user,
    subjectId: userId,
    toValue: call,
  });
}
