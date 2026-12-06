import {and, count, eq, isNull} from 'drizzle-orm';
import {AUDIT_ACTION, AUDIT_SUBJECT, FREE_PLAN_LIMIT, PLAN, PLAN_LIMIT_ERROR, PLANS, type Plan} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {apps, auditEvents, azureConnections, entraConnections, sourceCredentials, workspaces} from '@/lib/db/schema';
import {actorColumns, type Actor} from './actor';
import {activeAppsIn} from './app-scope';
import {NotFoundError, PlanLimitError, ValidationError} from './errors';

/*
 * [83] Plans. A workspace is on the free or the paid plan; new workspaces start free. A workspace from before plans
 * stores no plan and is never limited: it counts as paid. The free plan holds FREE_PLAN_LIMIT active applications and
 * connected sources; everything else (monitoring, notices, digests, share links) is never limited. A limit only refuses
 * adding past it: a workspace over it (moved back to free) keeps reading and editing all it has.
 */

/** A limit and how much of it is used; `limit` is null when the plan has none. */
export type PlanAllowance = {used: number; limit: number | null};
export type PlanUsage = {plan: Plan; apps: PlanAllowance; sources: PlanAllowance};

const SEE_PAID_PLAN = 'See the paid plan to add more; everything you have stays as it is.';

/** The plan a stored value means: none stored is a workspace from before plans, which counts as paid. */
function effectivePlan(stored: Plan | null): Plan {
  return stored ?? PLAN.paid;
}

/**
 * Reads the workspace's plan; with `isLocked`, holds its row until the transaction ends, so two adds cannot both take
 * the last place. FOR NO KEY UPDATE: two checks wait for each other, but not for the FOR KEY SHARE that any insert
 * referencing the workspace holds (the request's Idempotency-Key, among others), which FOR UPDATE would deadlock with.
 */
async function readPlan(db: AppDatabase, workspaceId: string, isLocked = false): Promise<Plan> {
  const query = db.select({plan: workspaces.plan}).from(workspaces).where(eq(workspaces.id, workspaceId));
  const [row] = isLocked ? await query.for('no key update') : await query;
  if (!row) {
    throw new NotFoundError('Workspace not found');
  }
  return effectivePlan(row.plan);
}

async function countActiveApps(db: AppDatabase, workspaceId: string): Promise<number> {
  const [row] = await db.select({n: count()}).from(apps).where(activeAppsIn(workspaceId));
  return row.n;
}

/** Connected sources: the workspace's code-host tokens that are not revoked, and [86] its Azure connection. */
async function countConnectedSources(db: AppDatabase, workspaceId: string): Promise<number> {
  const [tokens] = await db.select({n: count()}).from(sourceCredentials).where(and(eq(sourceCredentials.workspaceId, workspaceId), isNull(sourceCredentials.revokedAt)));
  const [azure] = await db.select({n: count()}).from(azureConnections).where(eq(azureConnections.workspaceId, workspaceId));
  // [87] A connected Microsoft Entra ID counts too; a disconnected one (its secret wiped) does not.
  const [entra] = await db.select({n: count()}).from(entraConnections).where(and(eq(entraConnections.workspaceId, workspaceId), isNull(entraConnections.disconnectedAt)));
  return tokens.n + azure.n + entra.n;
}

function limitOf(plan: Plan, freeLimit: number): number | null {
  return plan === PLAN.free ? freeLimit : null;
}

/** The workspace's plan, and how much of each limit it uses. */
export async function getPlanUsage(db: AppDatabase, workspaceId: string): Promise<PlanUsage> {
  const plan = await readPlan(db, workspaceId);
  return {
    plan,
    apps: {used: await countActiveApps(db, workspaceId), limit: limitOf(plan, FREE_PLAN_LIMIT.apps)},
    sources: {used: await countConnectedSources(db, workspaceId), limit: limitOf(plan, FREE_PLAN_LIMIT.sources)},
  };
}

/** How many more active applications fit, or null when the plan has no limit. Never below zero. */
export function appsRoom(usage: PlanUsage): number | null {
  return usage.apps.limit === null ? null : Math.max(0, usage.apps.limit - usage.apps.used);
}

/**
 * Refuses adding `adding` active applications (a new one, an import's new rows, or one brought back from the archive)
 * past the free plan's limit. Call it inside the transaction that writes.
 */
export async function assertRoomForApps(tx: AppDatabase, workspaceId: string, adding = 1): Promise<void> {
  const plan = await readPlan(tx, workspaceId, true);
  const limit = limitOf(plan, FREE_PLAN_LIMIT.apps);
  if (limit === null || adding <= 0) {
    return;
  }
  const used = await countActiveApps(tx, workspaceId);
  if (used + adding <= limit) {
    return;
  }
  const room = Math.max(0, limit - used);
  const message =
    adding === 1
      ? `The free plan holds ${limit} active applications, and this workspace has ${used}. ${SEE_PAID_PLAN}`
      : `This adds ${adding} applications, and the free plan has room for ${room} more (${used} of ${limit} used). Add at most ${room}, or see the paid plan.`;
  throw new PlanLimitError(message, PLAN_LIMIT_ERROR.apps);
}

/** Refuses connecting another source past the free plan's limit. Call it inside the transaction that writes. */
export async function assertRoomForSource(tx: AppDatabase, workspaceId: string): Promise<void> {
  const plan = await readPlan(tx, workspaceId, true);
  const limit = limitOf(plan, FREE_PLAN_LIMIT.sources);
  if (limit === null) {
    return;
  }
  const used = await countConnectedSources(tx, workspaceId);
  if (used < limit) {
    return;
  }
  throw new PlanLimitError(`The free plan holds ${limit} connected source, and this workspace has ${used}. ${SEE_PAID_PLAN}`, PLAN_LIMIT_ERROR.sources);
}

function validPlan(value: unknown): Plan {
  if (!(PLANS as readonly unknown[]).includes(value)) {
    throw new ValidationError(`plan must be one of: ${PLANS.join(', ')}`);
  }
  return value as Plan;
}

/**
 * An operator switches the workspace's plan (`scripts/set-plan.ts`), with a `workspace.plan_changed` audit event
 * (from: the plan stored before, empty for a workspace from before plans). Setting the plan it already has does nothing.
 */
export async function setWorkspacePlan(db: AppDatabase, workspaceId: string, value: unknown, actor: Actor, now = new Date()): Promise<Plan> {
  const plan = validPlan(value);
  if (!isUuid(workspaceId)) {
    throw new NotFoundError('Workspace not found');
  }
  return db.transaction(async (tx) => {
    const [row] = await tx.select({plan: workspaces.plan}).from(workspaces).where(eq(workspaces.id, workspaceId)).for('update');
    if (!row) {
      throw new NotFoundError('Workspace not found');
    }
    if (row.plan === plan) {
      return plan;
    }
    await tx.update(workspaces).set({plan}).where(eq(workspaces.id, workspaceId));
    await tx.insert(auditEvents).values({
      id: newId(),
      workspaceId,
      occurredAt: now,
      ...actorColumns(actor),
      action: AUDIT_ACTION.workspacePlanChanged,
      subjectKind: AUDIT_SUBJECT.workspace,
      subjectId: workspaceId,
      fromValue: row.plan,
      toValue: plan,
    });
    return plan;
  });
}
