import {and, asc, desc, eq, inArray, isNull, or} from 'drizzle-orm';
import {
  APP_CRITICALITY,
  ARRANGEMENT_OPEN_STATUSES,
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  CONTINUITY_GAP,
  CONTINUITY_LINKS_MAX,
  CONTINUITY_TEXT_MAX_LENGTH,
  CONTINUITY_TITLE_MAX_LENGTH,
  DISPOSAL_METHODS,
  ENTITY_ACTION,
  EXERCISE_RESULT,
  EXIT_TASK_KIND,
  EXIT_TASK_KINDS,
  EXIT_TASK_PROMPT,
  EXIT_TASK_STATUS,
  MATERIALITY,
  RECOVERY_MINUTES_MAX,
  type AppCriticality,
  type ArrangementStatus,
  type AuditAction,
  type ContinuityGap,
  type DisposalMethod,
  type ExerciseResult,
  type ExitTaskKind,
  type ExitTaskStatus,
} from '@/lib/constants';
import {todayIn} from '@/lib/contract-dates';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {
  apps,
  auditEvents,
  cimaArrangements,
  cimaProviders,
  continuityPlanAssets,
  continuityPlanProviders,
  continuityPlans,
  entityAssets,
  evidenceItems,
  exitTasks,
  legalEntities,
  memberships,
  recoveryExercises,
  users,
} from '@/lib/db/schema';
import {isIsoDateOnly} from '@/lib/notice-alerts';
import {exerciseOutcome} from '@/lib/recovery-outcome';
import {actorColumns, type Actor} from './actor';
import {memberId} from './cima-evidence';
import {ForbiddenError, NotFoundError, ValidationError, isUniqueViolation} from './errors';
import {assertEntityAccess, type EntityCaller, type NamedRef} from './legal-entities';
import {atMost, optionalLine, optionalText} from './validation';

/**
 * [104] Continuity, recovery and exit of a legal entity (spec F08, T08; R2 §7.2.5 and the outsourcing guidance).
 * A continuity plan links the entity's critical apps (its assets, [96], whose RTO and RPO stay on the asset) and its
 * providers ([97]), and records its plan document, backups, each provider's recovery evidence, alternative and exit plan,
 * all as evidence in the vault ([95]): there is no second file store. Recovery exercises are scheduled for one app of a
 * plan, and their result is recorded once by a person against the app's objectives as they stood that day: unknown is
 * never a pass, and a recorded exercise is never changed. Exit tasks belong to an outsourcing arrangement; terminating
 * one adds its data return or destruction and its exit plan as tasks (`promptExitTasks`). Every change is an audit event,
 * with from and to values for every field but free text, which is named only. Every write checks the entity role again
 * inside its own transaction, and an archived entity is read only.
 */

/**
 * Evidence in the vault ([95]), by id and title. A recorded exercise or a done exit task keeps its link once the evidence
 * is archived, marked so; a plan's own evidence fields hold live evidence only, so archived evidence there is a gap.
 */
export type EvidenceRef = {id: string; title: string; isArchived: boolean};

export type PlanAssetView = {
  assetId: string;
  appId: string;
  name: string;
  criticality: AppCriticality | null;
  /** The asset's recovery objectives, in hours; null is a gap. */
  rtoHours: number | null;
  rpoHours: number | null;
  /** The latest recorded exercise of this app in this plan; null: never tested. */
  latestResult: ExerciseResult | null;
  latestPerformedOn: string | null;
};

export type PlanProviderView = {providerId: string; name: string; alternative: string | null; recoveryEvidence: EvidenceRef | null; exitPlanEvidence: EvidenceRef | null};

export type ExerciseView = {
  id: string;
  planId: string;
  asset: NamedRef;
  title: string;
  scheduledOn: string;
  /** Scheduled for a day that has passed, with no result yet. */
  isOverdue: boolean;
  isRecorded: boolean;
  performedOn: string | null;
  isRecovered: boolean | null;
  recoveryMinutes: number | null;
  dataLossMinutes: number | null;
  /** The app's objectives, in hours, it is judged against: kept as they were when the result was recorded, its asset's current ones until then. */
  targetRtoHours: number | null;
  targetRpoHours: number | null;
  /** Against each objective, and overall; null until recorded. */
  rtoOutcome: ExerciseResult | null;
  rpoOutcome: ExerciseResult | null;
  result: ExerciseResult | null;
  exceptions: string | null;
  followUp: string | null;
  evidence: EvidenceRef | null;
  recordedByName: string | null;
  recordedAt: Date | null;
  createdAt: Date;
};

export type ContinuityPlanView = {
  id: string;
  entityId: string;
  title: string;
  scope: string | null;
  /** Null when nobody is accountable: none was named, or they are no longer a member of the workspace. */
  owner: NamedRef | null;
  planEvidence: EvidenceRef | null;
  backups: string | null;
  backupEvidence: EvidenceRef | null;
  assets: PlanAssetView[];
  providers: PlanProviderView[];
  /** Newest scheduled first. */
  exercises: ExerciseView[];
  gaps: ContinuityGap[];
  createdAt: Date;
  updatedAt: Date;
};

export type ExitTaskView = {
  id: string;
  entityId: string;
  arrangementId: string;
  provider: NamedRef;
  service: string;
  arrangementStatus: ArrangementStatus;
  kind: ExitTaskKind;
  title: string;
  dueOn: string | null;
  status: ExitTaskStatus;
  isOverdue: boolean;
  disposalMethod: DisposalMethod | null;
  evidence: EvidenceRef | null;
  doneOn: string | null;
  doneByName: string | null;
  /** Data returned or destroyed whose evidence was archived since: a gap, never a pass. */
  gaps: ContinuityGap[];
  createdAt: Date;
};

export type ContinuityRegister = {
  plans: ContinuityPlanView[];
  /** Open tasks first, the earliest due first. */
  exitTasks: ExitTaskView[];
  /**
   * AC1: the entity's critical apps no plan covers, and the providers of open material arrangements no plan names. An app
   * whose criticality, or a provider whose open arrangements' materiality, nobody recorded is listed too, marked unknown:
   * unknown is a gap, never a pass.
   */
  uncoveredApps: UncoveredRef[];
  uncoveredProviders: UncoveredRef[];
};

export type UncoveredRef = NamedRef & {isUnknown: boolean};

export type PlanInput = {
  title?: unknown;
  scope?: unknown;
  ownerUserId?: unknown;
  planEvidenceId?: unknown;
  backups?: unknown;
  backupEvidenceId?: unknown;
  assetIds?: unknown;
  providerIds?: unknown;
};
export type PlanProviderInput = {alternative?: unknown; recoveryEvidenceId?: unknown; exitPlanEvidenceId?: unknown};
export type ExerciseInput = {title?: unknown; assetId?: unknown; scheduledOn?: unknown};
export type ExerciseResultInput = {performedOn?: unknown; isRecovered?: unknown; recoveryMinutes?: unknown; dataLossMinutes?: unknown; exceptions?: unknown; followUp?: unknown; evidenceId?: unknown};
export type ExitTaskInput = {kind?: unknown; title?: unknown; dueOn?: unknown};
export type ExitTaskDoneInput = {doneOn?: unknown; disposalMethod?: unknown; evidenceId?: unknown};

type PlanRow = typeof continuityPlans.$inferSelect;
type ExerciseRow = typeof recoveryExercises.$inferSelect;
type TaskRow = typeof exitTasks.$inferSelect;
type SubjectKind = typeof AUDIT_SUBJECT.continuityPlan | typeof AUDIT_SUBJECT.recoveryExercise | typeof AUDIT_SUBJECT.exitTask;

const PLAN_NOT_FOUND = 'Continuity plan not found';
const EXERCISE_NOT_FOUND = 'Exercise not found';
const TASK_NOT_FOUND = 'Exit task not found';
const ARRANGEMENT_NOT_FOUND = 'Arrangement not found';
const IN_WRITE = {isLocked: true};
/** The plan fields a change can touch, by their API names, in the order the history lists them. */
const PLAN_FIELDS = ['title', 'scope', 'ownerUserId', 'planEvidenceId', 'backups', 'backupEvidenceId', 'assetIds', 'providerIds'] as const;
type PlanField = (typeof PLAN_FIELDS)[number];
/** Free text: the history names the field, never its text. */
const PLAN_NOTES: readonly PlanField[] = ['title', 'scope', 'backups'];
const PROVIDER_FIELDS = ['alternative', 'recoveryEvidenceId', 'exitPlanEvidenceId'] as const;
type ProviderField = (typeof PROVIDER_FIELDS)[number];
const PROVIDER_NOTES: readonly ProviderField[] = ['alternative'];

/** The signed-in person behind a result or a completed task: never an API key. */
function person(actor: Actor): {userId: string; name: string} {
  if (!actor.userId) {
    throw new ForbiddenError('Only a person signed in to App Register can do that: a script or an API key cannot');
  }
  return {userId: actor.userId, name: actor.name};
}

async function recordEvent(
  tx: AppDatabase,
  workspaceId: string,
  event: {action: AuditAction; subjectKind: SubjectKind; subjectId: string; fromValue?: string | null; toValue?: string | null; note?: string | null},
  actor: Actor,
  now: Date,
): Promise<void> {
  await tx.insert(auditEvents).values({
    id: newId(),
    workspaceId,
    occurredAt: now,
    ...actorColumns(actor),
    action: event.action,
    subjectKind: event.subjectKind,
    subjectId: event.subjectId,
    fromValue: event.fromValue ?? null,
    toValue: event.toValue ?? null,
    note: event.note ?? null,
  });
}

/** A field's value as the history keeps it: text, ids separated by spaces, or null for none. */
function historyValue(value: unknown): string | null {
  if (value === null || value === undefined || (Array.isArray(value) && value.length === 0)) {
    return null;
  }
  return Array.isArray(value) ? [...value].sort().join(' ') : String(value);
}

const sameValue = (a: unknown, b: unknown) => historyValue(a) === historyValue(b);

/** One event per changed field with its earlier and new value, and one naming the changed free text, without it. */
async function recordChanges<F extends string>(
  tx: AppDatabase,
  workspaceId: string,
  event: {action: AuditAction; subjectKind: SubjectKind; subjectId: string; about?: string},
  changes: {changed: readonly F[]; notes: readonly F[]; before: Record<F, unknown>; after: Record<F, unknown>},
  actor: Actor,
  now: Date,
): Promise<void> {
  const named = (fields: string) => (event.about ? `${fields} (${event.about})` : fields);
  for (const field of changes.changed.filter((name) => !changes.notes.includes(name))) {
    await recordEvent(tx, workspaceId, {...event, note: named(field), fromValue: historyValue(changes.before[field]), toValue: historyValue(changes.after[field])}, actor, now);
  }
  const notes = changes.changed.filter((name) => changes.notes.includes(name));
  if (notes.length > 0) {
    await recordEvent(tx, workspaceId, {...event, note: named(notes.join(', '))}, actor, now);
  }
}

/** The role check a write makes again inside its transaction, and the entity, which must not be archived. */
async function openEntity(tx: AppDatabase, workspaceId: string, entityId: string, caller: EntityCaller) {
  await assertEntityAccess(tx, workspaceId, entityId, caller, ENTITY_ACTION.record, IN_WRITE);
  const [entity] = await tx.select().from(legalEntities).where(and(eq(legalEntities.workspaceId, workspaceId), eq(legalEntities.id, entityId))).for('share');
  if (entity.archivedAt) {
    throw new ValidationError('This legal entity is archived: its continuity records can no longer be changed');
  }
  return entity;
}

async function entityTimeZone(db: AppDatabase, workspaceId: string, entityId: string): Promise<string> {
  const [entity] = isUuid(entityId) ? await db.select({timeZone: legalEntities.timeZone}).from(legalEntities).where(and(eq(legalEntities.workspaceId, workspaceId), eq(legalEntities.id, entityId))) : [];
  if (!entity) {
    throw new NotFoundError('Legal entity not found');
  }
  return entity.timeZone;
}

/** A strict calendar date (YYYY-MM-DD, a real day). */
function strictDate(value: unknown, label: string): string {
  if (typeof value !== 'string' || !isIsoDateOnly(value)) {
    throw new ValidationError(`${label} must be a date as YYYY-MM-DD`);
  }
  return value;
}

/** Optional free text of at most CONTINUITY_TEXT_MAX_LENGTH characters; empty is null. */
function longText(value: unknown, label: string): string | null {
  const text = optionalText(value, label);
  return text === null ? null : atMost(text, CONTINUITY_TEXT_MAX_LENGTH, label);
}

function requiredTitle(value: unknown): string {
  const title = optionalLine(value, 'title', CONTINUITY_TITLE_MAX_LENGTH);
  if (!title) {
    throw new ValidationError('Title is required');
  }
  return title;
}

/** Whole minutes from 0 to a year, or null: not measured. */
function optionalMinutes(value: unknown, label: string): number | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > RECOVERY_MINUTES_MAX) {
    throw new ValidationError(`${label} must be whole minutes from 0 to ${RECOVERY_MINUTES_MAX}, or null when it was not measured`);
  }
  return value;
}

function idList(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || value.some((id) => typeof id !== 'string' || !isUuid(id)) || value.length > CONTINUITY_LINKS_MAX) {
    throw new ValidationError(`${label} must be a list of at most ${CONTINUITY_LINKS_MAX} ids`);
  }
  return [...new Set((value as string[]).map((id) => id.toLowerCase()))].sort();
}

/** Evidence of this entity, not archived, by id; null clears it. Anything else is a 400. */
async function evidenceIdOf(db: AppDatabase, workspaceId: string, entityId: string, value: unknown, label: string): Promise<string | null> {
  if (value === null) {
    return null;
  }
  const [row] =
    typeof value === 'string' && isUuid(value)
      ? await db
          .select({id: evidenceItems.id})
          .from(evidenceItems)
          .where(and(eq(evidenceItems.workspaceId, workspaceId), eq(evidenceItems.entityId, entityId), eq(evidenceItems.id, value.toLowerCase()), isNull(evidenceItems.archivedAt)))
      : [];
  if (!row) {
    throw new ValidationError(`${label} must be evidence of this legal entity that is not archived`);
  }
  return row.id;
}

/** The entity's assets named, linked to it and whose application is not archived; an unknown one is a 400. */
async function assetIdsOf(db: AppDatabase, workspaceId: string, entityId: string, value: unknown): Promise<string[]> {
  const ids = idList(value, 'assetIds');
  const rows = ids.length
    ? await db
        .select({id: entityAssets.id})
        .from(entityAssets)
        .innerJoin(apps, eq(apps.id, entityAssets.appId))
        .where(and(eq(entityAssets.workspaceId, workspaceId), eq(entityAssets.entityId, entityId), isNull(entityAssets.removedAt), isNull(apps.archivedAt), inArray(entityAssets.id, ids)))
    : [];
  if (rows.length !== ids.length) {
    throw new ValidationError('assetIds must be assets of this legal entity whose application is not archived');
  }
  return ids;
}

/** The entity's providers named; an unknown one is a 400. */
async function providerIdsOf(db: AppDatabase, workspaceId: string, entityId: string, value: unknown): Promise<string[]> {
  const ids = idList(value, 'providerIds');
  const rows = ids.length
    ? await db
        .select({id: cimaProviders.id})
        .from(cimaProviders)
        .where(and(eq(cimaProviders.workspaceId, workspaceId), eq(cimaProviders.entityId, entityId), inArray(cimaProviders.id, ids)))
    : [];
  if (rows.length !== ids.length) {
    throw new ValidationError('providerIds must be providers of this legal entity');
  }
  return ids;
}

/** What a plan still lacks (AC1, T08). A gap is shown, never filled with a default; a missing test or exit plan is one. */
export function continuityGaps(plan: Pick<ContinuityPlanView, 'owner' | 'planEvidence' | 'backups' | 'backupEvidence' | 'assets' | 'providers' | 'exercises'>): ContinuityGap[] {
  const gaps: [boolean, ContinuityGap][] = [
    [plan.owner === null, CONTINUITY_GAP.owner],
    [plan.planEvidence === null, CONTINUITY_GAP.planDocument],
    [plan.assets.length === 0, CONTINUITY_GAP.noApps],
    [plan.assets.some((asset) => asset.rtoHours === null || asset.rpoHours === null), CONTINUITY_GAP.objectives],
    [plan.backups === null, CONTINUITY_GAP.backups],
    [plan.backupEvidence === null, CONTINUITY_GAP.backupEvidence],
    [plan.providers.some((provider) => provider.recoveryEvidence === null), CONTINUITY_GAP.providerRecovery],
    [plan.providers.some((provider) => provider.alternative === null), CONTINUITY_GAP.alternative],
    [plan.providers.some((provider) => provider.exitPlanEvidence === null), CONTINUITY_GAP.exitPlan],
    [plan.assets.some((asset) => asset.latestResult === null), CONTINUITY_GAP.untested],
    [plan.assets.some((asset) => asset.latestResult === EXERCISE_RESULT.fail), CONTINUITY_GAP.testFailed],
    [plan.assets.some((asset) => asset.latestResult === EXERCISE_RESULT.unknown), CONTINUITY_GAP.testUnknown],
    [plan.exercises.some((exercise) => exercise.isOverdue), CONTINUITY_GAP.exerciseOverdue],
  ];
  return gaps.filter(([isMissing]) => isMissing).map(([, gap]) => gap);
}

/** The evidence named, by id, with its title and whether it has been archived. */
async function evidenceRefs(db: AppDatabase, workspaceId: string, ids: (string | null)[]): Promise<Map<string, EvidenceRef>> {
  const known = [...new Set(ids.filter((id): id is string => id !== null))];
  const rows = known.length
    ? await db
        .select({id: evidenceItems.id, title: evidenceItems.title, archivedAt: evidenceItems.archivedAt})
        .from(evidenceItems)
        .where(and(eq(evidenceItems.workspaceId, workspaceId), inArray(evidenceItems.id, known)))
    : [];
  return new Map(rows.map((row) => [row.id, {id: row.id, title: row.title, isArchived: row.archivedAt !== null}]));
}

/** A link a record keeps, archived or not. */
const keptRef = (evidence: Map<string, EvidenceRef>, id: string | null) => (id ? (evidence.get(id) ?? null) : null);
/** A plan's own evidence: archived evidence no longer counts, so it is a gap until other evidence is linked. */
const liveRef = (evidence: Map<string, EvidenceRef>, id: string | null) => {
  const ref = keptRef(evidence, id);
  return ref && !ref.isArchived ? ref : null;
};

function exerciseView(row: ExerciseRow, asset: {name: string; rtoHours: number | null; rpoHours: number | null}, evidence: Map<string, EvidenceRef>, today: string): ExerciseView {
  const isRecorded = row.recordedAt !== null;
  const outcome = isRecorded && row.isRecovered !== null ? exerciseOutcome({...row, isRecovered: row.isRecovered}) : null;
  return {
    id: row.id,
    planId: row.planId,
    asset: {id: row.assetId, name: asset.name},
    title: row.title,
    scheduledOn: row.scheduledOn,
    isOverdue: !isRecorded && row.scheduledOn < today,
    isRecorded,
    performedOn: row.performedOn,
    isRecovered: row.isRecovered,
    recoveryMinutes: row.recoveryMinutes,
    dataLossMinutes: row.dataLossMinutes,
    targetRtoHours: isRecorded ? row.targetRtoHours : asset.rtoHours,
    targetRpoHours: isRecorded ? row.targetRpoHours : asset.rpoHours,
    rtoOutcome: outcome?.rto ?? null,
    rpoOutcome: outcome?.rpo ?? null,
    result: row.result,
    exceptions: row.exceptions,
    followUp: row.followUp,
    evidence: keptRef(evidence, row.evidenceId),
    recordedByName: row.recordedByName,
    recordedAt: row.recordedAt,
    createdAt: row.createdAt,
  };
}

/** The latest recorded exercise of each app: the latest day it ran, then the latest recorded. */
function latestByAsset(exercises: ExerciseView[]): Map<string, ExerciseView> {
  const latest = new Map<string, ExerciseView>();
  const recorded = exercises.filter((exercise) => exercise.isRecorded);
  const order = (exercise: ExerciseView) => `${exercise.performedOn}${exercise.recordedAt?.toISOString()}`;
  for (const exercise of recorded) {
    const before = latest.get(exercise.asset.id);
    if (!before || order(exercise) > order(before)) {
      latest.set(exercise.asset.id, exercise);
    }
  }
  return latest;
}

/** The entity's plans (or the ones named), with their apps, providers, exercises and gaps. */
async function planViews(db: AppDatabase, workspaceId: string, entityId: string, now: Date, ids?: string[]): Promise<ContinuityPlanView[]> {
  const today = todayIn(await entityTimeZone(db, workspaceId, entityId), now);
  const rows = await db
    .select({plan: continuityPlans, ownerName: users.name, ownerIsMember: memberships.userId})
    .from(continuityPlans)
    .leftJoin(users, eq(users.id, continuityPlans.ownerUserId))
    .leftJoin(memberships, and(eq(memberships.userId, continuityPlans.ownerUserId), eq(memberships.workspaceId, workspaceId)))
    .where(and(eq(continuityPlans.workspaceId, workspaceId), eq(continuityPlans.entityId, entityId), ...(ids ? [inArray(continuityPlans.id, ids)] : [])))
    .orderBy(asc(continuityPlans.title), asc(continuityPlans.id));
  const planIds = rows.map((row) => row.plan.id);
  if (planIds.length === 0) {
    return [];
  }
  const [assetLinks, providerLinks, exercises] = await Promise.all([
    db
      .select({planId: continuityPlanAssets.planId, asset: entityAssets, app: {id: apps.id, name: apps.name, criticality: apps.criticality}})
      .from(continuityPlanAssets)
      .innerJoin(entityAssets, eq(entityAssets.id, continuityPlanAssets.assetId))
      .innerJoin(apps, eq(apps.id, entityAssets.appId))
      // Archived apps and assets removed from the entity are left out of links and counts.
      .where(and(eq(continuityPlanAssets.workspaceId, workspaceId), inArray(continuityPlanAssets.planId, planIds), isNull(entityAssets.removedAt), isNull(apps.archivedAt)))
      .orderBy(asc(apps.name), asc(entityAssets.id)),
    db
      .select({link: continuityPlanProviders, name: cimaProviders.legalName})
      .from(continuityPlanProviders)
      .innerJoin(cimaProviders, eq(cimaProviders.id, continuityPlanProviders.providerId))
      .where(and(eq(continuityPlanProviders.workspaceId, workspaceId), inArray(continuityPlanProviders.planId, planIds)))
      .orderBy(asc(cimaProviders.legalName), asc(cimaProviders.id)),
    db
      .select({exercise: recoveryExercises, asset: {name: apps.name, rtoHours: entityAssets.rtoHours, rpoHours: entityAssets.rpoHours}})
      .from(recoveryExercises)
      .innerJoin(entityAssets, eq(entityAssets.id, recoveryExercises.assetId))
      .innerJoin(apps, eq(apps.id, entityAssets.appId))
      .where(and(eq(recoveryExercises.workspaceId, workspaceId), inArray(recoveryExercises.planId, planIds)))
      .orderBy(desc(recoveryExercises.scheduledOn), desc(recoveryExercises.createdAt)),
  ]);
  const evidence = await evidenceRefs(db, workspaceId, [
    ...rows.flatMap(({plan}) => [plan.planEvidenceId, plan.backupEvidenceId]),
    ...providerLinks.flatMap(({link}) => [link.recoveryEvidenceId, link.exitPlanEvidenceId]),
    ...exercises.map(({exercise}) => exercise.evidenceId),
  ]);
  const refOf = (id: string | null) => liveRef(evidence, id);
  return rows.map(({plan, ownerName, ownerIsMember}) => {
    const planExercises = exercises.filter(({exercise}) => exercise.planId === plan.id).map(({exercise, asset}) => exerciseView(exercise, asset, evidence, today));
    const latest = latestByAsset(planExercises);
    const view = {
      id: plan.id,
      entityId: plan.entityId,
      title: plan.title,
      scope: plan.scope,
      owner: plan.ownerUserId && ownerName && ownerIsMember ? {id: plan.ownerUserId, name: ownerName} : null,
      planEvidence: refOf(plan.planEvidenceId),
      backups: plan.backups,
      backupEvidence: refOf(plan.backupEvidenceId),
      assets: assetLinks
        .filter((link) => link.planId === plan.id)
        .map(({asset, app}) => ({
          assetId: asset.id,
          appId: app.id,
          name: app.name,
          criticality: app.criticality as AppCriticality | null,
          rtoHours: asset.rtoHours,
          rpoHours: asset.rpoHours,
          latestResult: latest.get(asset.id)?.result ?? null,
          latestPerformedOn: latest.get(asset.id)?.performedOn ?? null,
        })),
      providers: providerLinks
        .filter(({link}) => link.planId === plan.id)
        .map(({link, name}) => ({providerId: link.providerId, name, alternative: link.alternative, recoveryEvidence: refOf(link.recoveryEvidenceId), exitPlanEvidence: refOf(link.exitPlanEvidenceId)})),
      exercises: planExercises,
      createdAt: plan.createdAt,
      updatedAt: plan.updatedAt,
    };
    return {...view, gaps: continuityGaps(view)};
  });
}

/** Done, by a person (completing one needs one), with evidence that is not archived. */
const isDoneWithEvidence = (task: Pick<TaskRow, 'status' | 'evidenceId'>, evidence: Map<string, EvidenceRef>) =>
  task.status === EXIT_TASK_STATUS.done && liveRef(evidence, task.evidenceId) !== null;

/** The exit tasks of the entity's arrangements (or the ones named), open first, the earliest due first. */
async function taskViews(db: AppDatabase, workspaceId: string, entityId: string, now: Date, ids?: string[]): Promise<ExitTaskView[]> {
  const today = todayIn(await entityTimeZone(db, workspaceId, entityId), now);
  const rows = await db
    .select({task: exitTasks, providerId: cimaProviders.id, providerName: cimaProviders.legalName, service: cimaArrangements.service, arrangementStatus: cimaArrangements.status})
    .from(exitTasks)
    .innerJoin(cimaArrangements, eq(cimaArrangements.id, exitTasks.arrangementId))
    .innerJoin(cimaProviders, eq(cimaProviders.id, cimaArrangements.providerId))
    .where(and(eq(exitTasks.workspaceId, workspaceId), eq(exitTasks.entityId, entityId), ...(ids ? [inArray(exitTasks.id, ids)] : [])))
    // 'open' sorts after 'done': descending puts the open tasks first. Tasks added together (on termination) list the
    // data return or destruction first.
    .orderBy(desc(exitTasks.status), asc(exitTasks.dueOn), asc(exitTasks.createdAt), asc(exitTasks.kind), asc(exitTasks.id));
  const evidence = await evidenceRefs(db, workspaceId, rows.map(({task}) => task.evidenceId));
  return rows.map(({task, providerId, providerName, service, arrangementStatus}) => ({
    id: task.id,
    entityId: task.entityId,
    arrangementId: task.arrangementId,
    provider: {id: providerId, name: providerName},
    service,
    arrangementStatus,
    kind: task.kind,
    title: task.title,
    dueOn: task.dueOn,
    status: task.status,
    isOverdue: task.status === EXIT_TASK_STATUS.open && task.dueOn !== null && task.dueOn < today,
    disposalMethod: task.disposalMethod,
    evidence: keptRef(evidence, task.evidenceId),
    doneOn: task.doneOn,
    doneByName: task.doneByName,
    gaps: task.kind === EXIT_TASK_KIND.dataDisposal && task.status === EXIT_TASK_STATUS.done && !isDoneWithEvidence(task, evidence) ? [CONTINUITY_GAP.disposalEvidence] : [],
    createdAt: task.createdAt,
  }));
}

/**
 * AC1: the entity's active critical apps in no plan, and the providers of its open material arrangements in no plan.
 * An app of unknown criticality, or a provider whose open arrangements are of unknown materiality (and none material),
 * is listed too, marked unknown: it may need a plan, so unknown is never left out.
 */
async function uncovered(db: AppDatabase, workspaceId: string, entityId: string, plans: ContinuityPlanView[]): Promise<{uncoveredApps: UncoveredRef[]; uncoveredProviders: UncoveredRef[]}> {
  const coveredAssets = new Set(plans.flatMap((plan) => plan.assets.map((asset) => asset.assetId)));
  const coveredProviders = new Set(plans.flatMap((plan) => plan.providers.map((provider) => provider.providerId)));
  const [assets, arrangements] = await Promise.all([
    db
      .select({id: entityAssets.id, name: apps.name, criticality: apps.criticality})
      .from(entityAssets)
      .innerJoin(apps, eq(apps.id, entityAssets.appId))
      .where(
        and(
          eq(entityAssets.workspaceId, workspaceId),
          eq(entityAssets.entityId, entityId),
          isNull(entityAssets.removedAt),
          isNull(apps.archivedAt),
          or(eq(apps.criticality, APP_CRITICALITY.critical), isNull(apps.criticality)),
        ),
      )
      .orderBy(asc(apps.name), asc(entityAssets.id)),
    db
      .select({id: cimaProviders.id, name: cimaProviders.legalName, materiality: cimaArrangements.materiality})
      .from(cimaArrangements)
      .innerJoin(cimaProviders, eq(cimaProviders.id, cimaArrangements.providerId))
      .where(
        and(
          eq(cimaArrangements.workspaceId, workspaceId),
          eq(cimaArrangements.entityId, entityId),
          or(eq(cimaArrangements.materiality, MATERIALITY.material), isNull(cimaArrangements.materiality)),
          inArray(cimaArrangements.status, [...ARRANGEMENT_OPEN_STATUSES]),
        ),
      )
      .orderBy(asc(cimaProviders.legalName), asc(cimaProviders.id)),
  ]);
  const providerIds = [...new Set(arrangements.map((row) => row.id))];
  const uncoveredProviders = providerIds
    .filter((id) => !coveredProviders.has(id))
    .map((id) => {
      const rows = arrangements.filter((row) => row.id === id);
      return {id, name: rows[0].name, isUnknown: rows.every((row) => row.materiality === null)};
    });
  return {
    uncoveredApps: assets.filter((asset) => !coveredAssets.has(asset.id)).map(({id, name, criticality}) => ({id, name, isUnknown: criticality === null})),
    uncoveredProviders,
  };
}

/**
 * [104] Two records of one exit ([97] T03): once an arrangement has exit tasks of a kind, they decide its matching
 * evidence. The exit is evidenced when every exit step is done and at least one carries evidence (an exit sign-off can
 * be added as a step); the data, when its return or destruction is done with evidence. Done takes a person signed in,
 * and archived evidence no longer counts, so free text an API key writes on the arrangement cannot close either.
 * Arrangements with no task of a kind keep [97]'s free text for it.
 */
export type ExitRecord = {hasExitSteps: boolean; isExitEvidenced: boolean; hasDataDisposal: boolean; isDataEvidenced: boolean};

export async function exitRecords(db: AppDatabase, workspaceId: string, arrangementIds: string[]): Promise<Map<string, ExitRecord>> {
  const tasks = arrangementIds.length
    ? await db
        .select({arrangementId: exitTasks.arrangementId, kind: exitTasks.kind, status: exitTasks.status, evidenceId: exitTasks.evidenceId})
        .from(exitTasks)
        .where(and(eq(exitTasks.workspaceId, workspaceId), inArray(exitTasks.arrangementId, arrangementIds)))
    : [];
  const evidence = await evidenceRefs(db, workspaceId, tasks.map((task) => task.evidenceId));
  const records = new Map<string, ExitRecord>();
  for (const arrangementId of new Set(tasks.map((task) => task.arrangementId))) {
    const ofKind = (kind: ExitTaskKind) => tasks.filter((task) => task.arrangementId === arrangementId && task.kind === kind);
    const steps = ofKind(EXIT_TASK_KIND.exitStep);
    const disposal = ofKind(EXIT_TASK_KIND.dataDisposal);
    records.set(arrangementId, {
      hasExitSteps: steps.length > 0,
      isExitEvidenced: steps.length > 0 && steps.every((task) => task.status === EXIT_TASK_STATUS.done) && steps.some((task) => isDoneWithEvidence(task, evidence)),
      hasDataDisposal: disposal.length > 0,
      isDataEvidenced: disposal.some((task) => isDoneWithEvidence(task, evidence)),
    });
  }
  return records;
}

/** The Continuity tab: every plan, every exit task and what no plan covers yet. Callers check read access first. */
export async function continuityRegister(db: AppDatabase, workspaceId: string, entityId: string, now = new Date()): Promise<ContinuityRegister> {
  const [plans, tasks] = await Promise.all([planViews(db, workspaceId, entityId, now), taskViews(db, workspaceId, entityId, now)]);
  return {plans, exitTasks: tasks, ...(await uncovered(db, workspaceId, entityId, plans))};
}

/** One plan of the entity; a 404 for an id of another entity or workspace. Callers check read access first. */
export async function getContinuityPlan(db: AppDatabase, workspaceId: string, entityId: string, planId: string, now = new Date()): Promise<ContinuityPlanView> {
  const [view] = isUuid(planId) ? await planViews(db, workspaceId, entityId, now, [planId]) : [];
  if (!view) {
    throw new NotFoundError(PLAN_NOT_FOUND);
  }
  return view;
}

/** A repeated write answers with the record as it is now (`replayBody`), found by its id alone. */
export async function getContinuityPlanById(db: AppDatabase, workspaceId: string, planId: string): Promise<ContinuityPlanView> {
  const [row] = isUuid(planId) ? await db.select({entityId: continuityPlans.entityId}).from(continuityPlans).where(and(eq(continuityPlans.workspaceId, workspaceId), eq(continuityPlans.id, planId))) : [];
  if (!row) {
    throw new NotFoundError(PLAN_NOT_FOUND);
  }
  return getContinuityPlan(db, workspaceId, row.entityId, planId);
}

export async function getExerciseById(db: AppDatabase, workspaceId: string, exerciseId: string, now = new Date()): Promise<ExerciseView> {
  const [row] = isUuid(exerciseId)
    ? await db.select({entityId: recoveryExercises.entityId, planId: recoveryExercises.planId}).from(recoveryExercises).where(and(eq(recoveryExercises.workspaceId, workspaceId), eq(recoveryExercises.id, exerciseId)))
    : [];
  if (!row) {
    throw new NotFoundError(EXERCISE_NOT_FOUND);
  }
  const plan = await getContinuityPlan(db, workspaceId, row.entityId, row.planId, now);
  return plan.exercises.find((exercise) => exercise.id === exerciseId)!;
}

export async function getExitTaskById(db: AppDatabase, workspaceId: string, taskId: string, now = new Date()): Promise<ExitTaskView> {
  const [row] = isUuid(taskId) ? await db.select({entityId: exitTasks.entityId}).from(exitTasks).where(and(eq(exitTasks.workspaceId, workspaceId), eq(exitTasks.id, taskId))) : [];
  if (!row) {
    throw new NotFoundError(TASK_NOT_FOUND);
  }
  const [view] = await taskViews(db, workspaceId, row.entityId, now, [taskId]);
  return view;
}

/** The plan fields sent, checked; a field left out is undefined and keeps its value. */
async function checkPlan(db: AppDatabase, workspaceId: string, entityId: string, input: PlanInput) {
  return {
    title: input.title === undefined ? undefined : requiredTitle(input.title),
    scope: input.scope === undefined ? undefined : longText(input.scope, 'scope'),
    ownerUserId: input.ownerUserId === undefined ? undefined : await memberId(db, workspaceId, input.ownerUserId),
    planEvidenceId: input.planEvidenceId === undefined ? undefined : await evidenceIdOf(db, workspaceId, entityId, input.planEvidenceId, 'planEvidenceId'),
    backups: input.backups === undefined ? undefined : longText(input.backups, 'backups'),
    backupEvidenceId: input.backupEvidenceId === undefined ? undefined : await evidenceIdOf(db, workspaceId, entityId, input.backupEvidenceId, 'backupEvidenceId'),
    assetIds: input.assetIds === undefined ? undefined : await assetIdsOf(db, workspaceId, entityId, input.assetIds),
    providerIds: input.providerIds === undefined ? undefined : await providerIdsOf(db, workspaceId, entityId, input.providerIds),
  };
}

type PlanLinks = {workspaceId: string; entityId: string; planId: string};

async function replaceAssets(tx: AppDatabase, owner: PlanLinks, assetIds: string[] | undefined, now: Date): Promise<void> {
  if (assetIds === undefined) {
    return;
  }
  await tx.delete(continuityPlanAssets).where(eq(continuityPlanAssets.planId, owner.planId));
  if (assetIds.length > 0) {
    await tx.insert(continuityPlanAssets).values(assetIds.map((assetId) => ({id: newId(), ...owner, assetId, createdAt: now})));
  }
}

/** Providers taken off lose what the plan recorded about them; the ones kept keep it. */
async function replaceProviders(tx: AppDatabase, owner: PlanLinks, providerIds: string[] | undefined, before: string[], now: Date): Promise<void> {
  if (providerIds === undefined) {
    return;
  }
  const removed = before.filter((id) => !providerIds.includes(id));
  const added = providerIds.filter((id) => !before.includes(id));
  if (removed.length > 0) {
    await tx.delete(continuityPlanProviders).where(and(eq(continuityPlanProviders.planId, owner.planId), inArray(continuityPlanProviders.providerId, removed)));
  }
  if (added.length > 0) {
    await tx.insert(continuityPlanProviders).values(added.map((providerId) => ({id: newId(), ...owner, providerId, createdAt: now, updatedAt: now})));
  }
}

/** AC1: a contributor (or the compliance owner, or an Admin) adds a plan: a title, and anything else known so far. */
export async function createContinuityPlan(db: AppDatabase, workspaceId: string, entityId: string, input: PlanInput, actor: Actor, caller: EntityCaller, now = new Date()): Promise<ContinuityPlanView> {
  const id = newId();
  await db.transaction(async (tx) => {
    await openEntity(tx, workspaceId, entityId, caller);
    const fields = await checkPlan(tx, workspaceId, entityId, {...input, title: input.title ?? null});
    await tx.insert(continuityPlans).values({
      id,
      workspaceId,
      entityId,
      title: fields.title!,
      scope: fields.scope ?? null,
      ownerUserId: fields.ownerUserId ?? null,
      planEvidenceId: fields.planEvidenceId ?? null,
      backups: fields.backups ?? null,
      backupEvidenceId: fields.backupEvidenceId ?? null,
      createdAt: now,
      updatedAt: now,
    });
    const owner = {workspaceId, entityId, planId: id};
    await replaceAssets(tx, owner, fields.assetIds, now);
    await replaceProviders(tx, owner, fields.providerIds, [], now);
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.continuityPlanAdded, subjectKind: AUDIT_SUBJECT.continuityPlan, subjectId: id}, actor, now);
  });
  return getContinuityPlan(db, workspaceId, entityId, id, now);
}

/** A plan of the entity, locked for a change. */
async function lockedPlan(tx: AppDatabase, workspaceId: string, entityId: string, planId: string): Promise<PlanRow> {
  const [row] = isUuid(planId)
    ? await tx
        .select()
        .from(continuityPlans)
        .where(and(eq(continuityPlans.workspaceId, workspaceId), eq(continuityPlans.entityId, entityId), eq(continuityPlans.id, planId)))
        .for('update')
    : [];
  if (!row) {
    throw new NotFoundError(PLAN_NOT_FOUND);
  }
  return row;
}

/** AC1: only the fields sent change, each in the history (free text by name only); sending what is there records nothing. */
export async function updateContinuityPlan(db: AppDatabase, workspaceId: string, entityId: string, planId: string, input: PlanInput, actor: Actor, caller: EntityCaller, now = new Date()): Promise<ContinuityPlanView> {
  await db.transaction(async (tx) => {
    await openEntity(tx, workspaceId, entityId, caller);
    const row = await lockedPlan(tx, workspaceId, entityId, planId);
    const fields = await checkPlan(tx, workspaceId, entityId, input);
    const [assets, providers] = await Promise.all([
      tx.select({id: continuityPlanAssets.assetId}).from(continuityPlanAssets).where(eq(continuityPlanAssets.planId, planId)),
      tx.select({id: continuityPlanProviders.providerId}).from(continuityPlanProviders).where(eq(continuityPlanProviders.planId, planId)),
    ]);
    const before: Record<PlanField, unknown> = {...row, assetIds: assets.map((asset) => asset.id), providerIds: providers.map((provider) => provider.id)};
    const after: Record<PlanField, unknown> = Object.fromEntries(PLAN_FIELDS.map((field) => [field, fields[field] === undefined ? before[field] : fields[field]])) as Record<PlanField, unknown>;
    const changed = PLAN_FIELDS.filter((field) => fields[field] !== undefined && !sameValue(before[field], after[field]));
    if (changed.length === 0) {
      return;
    }
    const columns = Object.fromEntries(changed.filter((field) => field !== 'assetIds' && field !== 'providerIds').map((field) => [field, after[field]]));
    await tx.update(continuityPlans).set({...columns, updatedAt: now}).where(eq(continuityPlans.id, planId));
    const owner = {workspaceId, entityId, planId};
    await replaceAssets(tx, owner, changed.includes('assetIds') ? fields.assetIds : undefined, now);
    await replaceProviders(tx, owner, changed.includes('providerIds') ? fields.providerIds : undefined, before.providerIds as string[], now);
    await recordChanges(tx, workspaceId, {action: AUDIT_ACTION.continuityPlanChanged, subjectKind: AUDIT_SUBJECT.continuityPlan, subjectId: planId}, {changed, notes: PLAN_NOTES, before, after}, actor, now);
  });
  return getContinuityPlan(db, workspaceId, entityId, planId, now);
}

/** AC1: what the plan records about one of its providers: an alternative, its recovery evidence and its exit plan. */
export async function updatePlanProvider(
  db: AppDatabase,
  workspaceId: string,
  entityId: string,
  planId: string,
  providerId: string,
  input: PlanProviderInput,
  actor: Actor,
  caller: EntityCaller,
  now = new Date(),
): Promise<ContinuityPlanView> {
  await db.transaction(async (tx) => {
    await openEntity(tx, workspaceId, entityId, caller);
    await lockedPlan(tx, workspaceId, entityId, planId);
    const [link] = isUuid(providerId)
      ? await tx
          .select()
          .from(continuityPlanProviders)
          .where(and(eq(continuityPlanProviders.planId, planId), eq(continuityPlanProviders.providerId, providerId)))
          .for('update')
      : [];
    if (!link) {
      throw new NotFoundError('This provider is not linked to the plan: link it first');
    }
    const fields = {
      alternative: input.alternative === undefined ? undefined : longText(input.alternative, 'alternative'),
      recoveryEvidenceId: input.recoveryEvidenceId === undefined ? undefined : await evidenceIdOf(tx, workspaceId, entityId, input.recoveryEvidenceId, 'recoveryEvidenceId'),
      exitPlanEvidenceId: input.exitPlanEvidenceId === undefined ? undefined : await evidenceIdOf(tx, workspaceId, entityId, input.exitPlanEvidenceId, 'exitPlanEvidenceId'),
    };
    const changed = PROVIDER_FIELDS.filter((field) => fields[field] !== undefined && fields[field] !== link[field]);
    if (changed.length === 0) {
      return;
    }
    const after = {...link, ...Object.fromEntries(changed.map((field) => [field, fields[field]]))};
    await tx.update(continuityPlanProviders).set({...Object.fromEntries(changed.map((field) => [field, fields[field]])), updatedAt: now}).where(eq(continuityPlanProviders.id, link.id));
    await tx.update(continuityPlans).set({updatedAt: now}).where(eq(continuityPlans.id, planId));
    await recordChanges(
      tx,
      workspaceId,
      {action: AUDIT_ACTION.continuityProviderChanged, subjectKind: AUDIT_SUBJECT.continuityPlan, subjectId: planId, about: providerId},
      {changed, notes: PROVIDER_NOTES, before: link, after},
      actor,
      now,
    );
  });
  return getContinuityPlan(db, workspaceId, entityId, planId, now);
}

/**
 * AC2: an exercise of one app the plan covers, scheduled for today or a later day in the entity's time zone. An exercise
 * cannot be cancelled, so one for a past day, overdue at once, is refused.
 */
export async function scheduleExercise(db: AppDatabase, workspaceId: string, entityId: string, planId: string, input: ExerciseInput, actor: Actor, caller: EntityCaller, now = new Date()): Promise<ExerciseView> {
  const title = requiredTitle(input.title);
  const scheduledOn = strictDate(input.scheduledOn, 'scheduledOn');
  const id = newId();
  await db.transaction(async (tx) => {
    const entity = await openEntity(tx, workspaceId, entityId, caller);
    if (scheduledOn < todayIn(entity.timeZone, now)) {
      throw new ValidationError('scheduledOn cannot be in the past: an exercise cannot be cancelled, so schedule it for today or later');
    }
    await lockedPlan(tx, workspaceId, entityId, planId);
    const [link] =
      typeof input.assetId === 'string' && isUuid(input.assetId)
        ? await tx
            .select({assetId: continuityPlanAssets.assetId})
            .from(continuityPlanAssets)
            .innerJoin(entityAssets, eq(entityAssets.id, continuityPlanAssets.assetId))
            .innerJoin(apps, eq(apps.id, entityAssets.appId))
            .where(and(eq(continuityPlanAssets.planId, planId), eq(continuityPlanAssets.assetId, input.assetId.toLowerCase()), isNull(entityAssets.removedAt), isNull(apps.archivedAt)))
        : [];
    if (!link) {
      throw new ValidationError('assetId must be an app this plan covers');
    }
    await tx.insert(recoveryExercises).values({id, workspaceId, entityId, planId, assetId: link.assetId, title, scheduledOn, createdAt: now, updatedAt: now});
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.exerciseScheduled, subjectKind: AUDIT_SUBJECT.recoveryExercise, subjectId: id, toValue: scheduledOn, note: link.assetId}, actor, now);
  });
  return getExerciseById(db, workspaceId, id, now);
}

/**
 * AC2, T08: a person signed in records how an exercise went, once: the day it ran (not in the future), whether the app
 * was recovered, the recovery duration and data loss in minutes (null when not measured: unknown), exceptions, follow-up
 * (needed unless it passed) and evidence from the vault. It is judged against the app's RTO and RPO as they stand now,
 * which are kept with it. A recorded exercise cannot be changed: recording it again is a 400.
 */
export async function recordExerciseResult(
  db: AppDatabase,
  workspaceId: string,
  entityId: string,
  exerciseId: string,
  input: ExerciseResultInput,
  actor: Actor,
  caller: EntityCaller,
  now = new Date(),
): Promise<ExerciseView> {
  const recorder = person(actor);
  const performedOn = strictDate(input.performedOn, 'performedOn');
  if (typeof input.isRecovered !== 'boolean') {
    throw new ValidationError('isRecovered must be true or false: was the app recovered?');
  }
  const measured = {
    isRecovered: input.isRecovered,
    recoveryMinutes: optionalMinutes(input.recoveryMinutes, 'recoveryMinutes'),
    dataLossMinutes: optionalMinutes(input.dataLossMinutes, 'dataLossMinutes'),
  };
  const exceptions = longText(input.exceptions, 'exceptions');
  const followUp = longText(input.followUp, 'followUp');
  await db.transaction(async (tx) => {
    const entity = await openEntity(tx, workspaceId, entityId, caller);
    const [row] = isUuid(exerciseId)
      ? await tx
          .select({exercise: recoveryExercises, rtoHours: entityAssets.rtoHours, rpoHours: entityAssets.rpoHours})
          .from(recoveryExercises)
          .innerJoin(entityAssets, eq(entityAssets.id, recoveryExercises.assetId))
          .where(and(eq(recoveryExercises.workspaceId, workspaceId), eq(recoveryExercises.entityId, entityId), eq(recoveryExercises.id, exerciseId)))
          .for('update', {of: recoveryExercises})
      : [];
    if (!row) {
      throw new NotFoundError(EXERCISE_NOT_FOUND);
    }
    if (row.exercise.recordedAt !== null) {
      throw new ValidationError('This exercise is already recorded: a recorded exercise cannot be changed. Schedule a new one');
    }
    if (performedOn > todayIn(entity.timeZone, now)) {
      throw new ValidationError('performedOn cannot be in the future: record the result once the exercise has run');
    }
    const targets = {targetRtoHours: row.rtoHours, targetRpoHours: row.rpoHours};
    const {result} = exerciseOutcome({...measured, ...targets});
    if (result !== EXERCISE_RESULT.pass && followUp === null) {
      throw new ValidationError('followUp is required unless the exercise passed: say what will be done about it');
    }
    const evidenceId = input.evidenceId === undefined || input.evidenceId === null ? null : await evidenceIdOf(tx, workspaceId, entityId, input.evidenceId, 'evidenceId');
    await tx
      .update(recoveryExercises)
      .set({performedOn, ...measured, ...targets, result, exceptions, followUp, evidenceId, recordedByUserId: recorder.userId, recordedByName: recorder.name, recordedAt: now, updatedAt: now})
      .where(eq(recoveryExercises.id, exerciseId));
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.exerciseRecorded, subjectKind: AUDIT_SUBJECT.recoveryExercise, subjectId: exerciseId, toValue: result, note: performedOn}, actor, now);
  });
  return getExerciseById(db, workspaceId, exerciseId, now);
}

/** The arrangement is this entity's: locked while a task is added to it. */
async function assertArrangement(tx: AppDatabase, workspaceId: string, entityId: string, arrangementId: string): Promise<void> {
  const [row] = isUuid(arrangementId)
    ? await tx
        .select({id: cimaArrangements.id})
        .from(cimaArrangements)
        .where(and(eq(cimaArrangements.workspaceId, workspaceId), eq(cimaArrangements.entityId, entityId), eq(cimaArrangements.id, arrangementId)))
        .for('share')
    : [];
  if (!row) {
    throw new NotFoundError(ARRANGEMENT_NOT_FOUND);
  }
}

function taskKindOf(value: unknown): ExitTaskKind {
  if (value === undefined || value === null) {
    return EXIT_TASK_KIND.exitStep;
  }
  const kind = EXIT_TASK_KINDS.find((allowed) => allowed === value);
  if (!kind) {
    throw new ValidationError(`kind must be one of: ${EXIT_TASK_KINDS.join(', ')}`);
  }
  return kind;
}

/**
 * AC1: an exit step of an arrangement (or its data return or destruction, once per arrangement), before or after it is
 * terminated, with an optional due date that is not in the past.
 */
export async function addExitTask(db: AppDatabase, workspaceId: string, entityId: string, arrangementId: string, input: ExitTaskInput, actor: Actor, caller: EntityCaller, now = new Date()): Promise<ExitTaskView> {
  const kind = taskKindOf(input.kind);
  const title = kind === EXIT_TASK_KIND.dataDisposal && (input.title === undefined || input.title === null) ? EXIT_TASK_PROMPT.dataDisposal : requiredTitle(input.title);
  const dueOn = input.dueOn === undefined || input.dueOn === null ? null : strictDate(input.dueOn, 'dueOn');
  const id = newId();
  await db
    .transaction(async (tx) => {
      const entity = await openEntity(tx, workspaceId, entityId, caller);
      if (dueOn && dueOn < todayIn(entity.timeZone, now)) {
        throw new ValidationError('dueOn cannot be in the past');
      }
      await assertArrangement(tx, workspaceId, entityId, arrangementId);
      await tx.insert(exitTasks).values({id, workspaceId, entityId, arrangementId, kind, title, dueOn, createdAt: now, updatedAt: now});
      await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.exitTaskAdded, subjectKind: AUDIT_SUBJECT.exitTask, subjectId: id, toValue: kind, note: arrangementId}, actor, now);
    })
    .catch((error: unknown) => {
      throw isUniqueViolation(error) ? new ValidationError('This arrangement already has its data return or destruction task') : error;
    });
  return getExitTaskById(db, workspaceId, id, now);
}

/**
 * T08: terminating an arrangement (in its transaction) adds its exit tasks when they are missing: returning or destroying
 * the entity's data, unless it is a non-IT service known to have no cyber exposure, and carrying out the exit plan,
 * unless exit steps are already listed. Each added task is an audit event.
 */
export async function promptExitTasks(
  tx: AppDatabase,
  workspaceId: string,
  entityId: string,
  arrangement: {id: string; isNonIt: boolean; hasCyberExposure: boolean | null},
  actor: Actor,
  now: Date,
): Promise<void> {
  const existing = await tx.select({kind: exitTasks.kind}).from(exitTasks).where(eq(exitTasks.arrangementId, arrangement.id));
  const holdsNoData = arrangement.isNonIt && arrangement.hasCyberExposure === false;
  const prompts: {kind: ExitTaskKind; title: string}[] = [
    ...(holdsNoData || existing.some((task) => task.kind === EXIT_TASK_KIND.dataDisposal) ? [] : [{kind: EXIT_TASK_KIND.dataDisposal, title: EXIT_TASK_PROMPT.dataDisposal}]),
    ...(existing.some((task) => task.kind === EXIT_TASK_KIND.exitStep) ? [] : [{kind: EXIT_TASK_KIND.exitStep, title: EXIT_TASK_PROMPT.exitPlan}]),
  ];
  for (const prompt of prompts) {
    const id = newId();
    await tx.insert(exitTasks).values({id, workspaceId, entityId, arrangementId: arrangement.id, ...prompt, createdAt: now, updatedAt: now});
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.exitTaskAdded, subjectKind: AUDIT_SUBJECT.exitTask, subjectId: id, toValue: prompt.kind, note: arrangement.id}, actor, now);
  }
}

function disposalMethodOf(value: unknown): DisposalMethod {
  const method = DISPOSAL_METHODS.find((allowed) => allowed === value);
  if (!method) {
    throw new ValidationError(`disposalMethod must be one of: ${DISPOSAL_METHODS.join(', ')}: was the data returned or destroyed?`);
  }
  return method;
}

/**
 * AC1, T08: a person signed in records an exit task done, on a day not in the future. Returning or destroying data is done
 * only with how it was done and evidence of it from the vault. Done means done: completing it again is a 400.
 */
export async function completeExitTask(db: AppDatabase, workspaceId: string, entityId: string, taskId: string, input: ExitTaskDoneInput, actor: Actor, caller: EntityCaller, now = new Date()): Promise<ExitTaskView> {
  const doer = person(actor);
  const doneOn = strictDate(input.doneOn, 'doneOn');
  await db.transaction(async (tx) => {
    const entity = await openEntity(tx, workspaceId, entityId, caller);
    const [task]: TaskRow[] = isUuid(taskId)
      ? await tx
          .select()
          .from(exitTasks)
          .where(and(eq(exitTasks.workspaceId, workspaceId), eq(exitTasks.entityId, entityId), eq(exitTasks.id, taskId)))
          .for('update')
      : [];
    if (!task) {
      throw new NotFoundError(TASK_NOT_FOUND);
    }
    if (task.status === EXIT_TASK_STATUS.done) {
      throw new ValidationError('This exit task is already done: it cannot be changed');
    }
    if (doneOn > todayIn(entity.timeZone, now)) {
      throw new ValidationError('doneOn cannot be in the future');
    }
    const isDisposal = task.kind === EXIT_TASK_KIND.dataDisposal;
    if (!isDisposal && input.disposalMethod !== undefined && input.disposalMethod !== null) {
      throw new ValidationError('Only the data return or destruction task records a disposal method');
    }
    const disposalMethod = isDisposal ? disposalMethodOf(input.disposalMethod) : null;
    const hasEvidence = input.evidenceId !== undefined && input.evidenceId !== null;
    if (isDisposal && !hasEvidence) {
      throw new ValidationError('evidenceId is required: add the provider’s certificate or confirmation of return or destruction to the evidence vault first');
    }
    const evidenceId = hasEvidence ? await evidenceIdOf(tx, workspaceId, entityId, input.evidenceId, 'evidenceId') : null;
    await tx
      .update(exitTasks)
      .set({status: EXIT_TASK_STATUS.done, doneOn, disposalMethod, evidenceId, doneByUserId: doer.userId, doneByName: doer.name, doneAt: now, updatedAt: now})
      .where(eq(exitTasks.id, taskId));
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.exitTaskCompleted, subjectKind: AUDIT_SUBJECT.exitTask, subjectId: taskId, fromValue: task.status, toValue: EXIT_TASK_STATUS.done, note: disposalMethod ?? doneOn}, actor, now);
  });
  return getExitTaskById(db, workspaceId, taskId, now);
}
