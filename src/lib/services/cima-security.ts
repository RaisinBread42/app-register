import {and, asc, desc, eq, inArray, isNull, ne} from 'drizzle-orm';
import {
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  CADENCE_BASIS,
  CONTROL_COVERAGE,
  ENTITY_ACTION,
  EVIDENCE_LINKS_MAX,
  EVIDENCE_STATE,
  FINDING_STATUS,
  MATCH_STATUS,
  MONITORING_SOURCE_ID,
  NOTICE_REMEDIATION_GAP,
  NOTICE_SEVERITY,
  NOTICE_SOURCE,
  PACK_KEY,
  PERSON_STATUS,
  SECURITY_AREAS,
  SECURITY_AREA_CONTROL,
  SECURITY_CADENCE_MONTHS_MAX,
  SECURITY_CLAUSE_CADENCE,
  SECURITY_POLICY_DEFAULT_MONTHS,
  SECURITY_RESULT,
  SECURITY_TASK_GAP,
  SECURITY_TASK_STATE,
  type AuditAction,
  type CadenceBasis,
  type ControlCoverage,
  type EntityAction,
  type EvidenceState,
  type FindingSeverity,
  type MatchStatus,
  type NoticeRemediationGap,
  type SecurityArea,
  type SecurityResult,
  type SecurityTaskGap,
  type SecurityTaskState,
} from '@/lib/constants';
import {PACKS} from '@/lib/cima/packs';
import {todayIn} from '@/lib/contract-dates';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {
  appNoticeMatches,
  apps,
  auditEvents,
  entityAssets,
  evidenceItems,
  evidenceVersions,
  findings,
  legalEntities,
  memberships,
  notices,
  people,
  securityResults,
  securityTaskEvidence,
  securityTasks,
  users,
} from '@/lib/db/schema';
import {actorColumns, type Actor} from './actor';
import {versionState} from './cima-control-signals';
import {addMonthsIso, memberId} from './cima-evidence';
import {ForbiddenError, NotFoundError, ValidationError} from './errors';
import {assertEntityAccess, type EntityCaller} from './legal-entities';
import {listMonitoringSources, type MonitoringSource} from './monitoring-sources';

/**
 * [103] Technical security evidence of a legal entity (spec F07, T07). One evidence task per area (access reviews,
 * patching, penetration tests...), each with a cadence from a verified clause or the entity's own policy, which counts
 * only once a second person approves it. A task is evidenced by results imported from outside scanners and testers
 * (`cima-security-import.ts`) and by evidence from the vault ([95]) a person has reviewed; App Register never runs a scan.
 * A task whose control only outside evidence can satisfy is evidenced by the vault alone. A failed result opens a
 * finding ([95]) and the task reads failed until a reviewer closes it; a task evidenced longer ago than its cadence is
 * stale, never healthy; one never evidenced is a gap. Critical dependency notices on the entity's applications are listed
 * with the remediation assigned to each, from the notices' own actions.
 */

export type SecurityEvidenceRef = {id: string; title: string; collectedOn: string; expiresOn: string; state: EvidenceState; isReviewed: boolean};

export type SecurityResultView = {
  id: string;
  taskId: string;
  area: SecurityArea;
  tool: string;
  reference: string;
  scope: string;
  performedOn: string;
  result: SecurityResult;
  severity: FindingSeverity | null;
  remediation: string | null;
  findingId: string | null;
  isRetest: boolean;
  importedByName: string;
  createdAt: Date;
};

export type SecurityTaskView = {
  id: string;
  entityId: string;
  area: SecurityArea;
  controlRef: string;
  /** How the pack covers its control; external evidence means only the vault can evidence the task. */
  coverage: ControlCoverage | null;
  isExternalOnly: boolean;
  cadenceMonths: number;
  cadenceBasis: CadenceBasis;
  /** The cadence staleness is judged by: never a policy still waiting for approval (`cadence_in_force_months`). */
  cadenceInForceMonths: number;
  /** The verified clause a clause cadence cites, as "R2 9.1(h)"; null for a policy. */
  cadenceClause: string | null;
  cadenceSetByUserId: string | null;
  cadenceSetByName: string | null;
  cadenceApprovedByName: string | null;
  cadenceApprovedAt: Date | null;
  /** Null when nobody is accountable: none was named, or they are no longer a member of the workspace. */
  owner: {id: string; name: string} | null;
  evidence: SecurityEvidenceRef[];
  /** The latest day a passing result was performed or reviewed, unexpired evidence was collected; null when never. */
  lastEvidencedOn: string | null;
  /** When it is next due: the last evidenced day plus the cadence in force; null when never evidenced (due now). */
  dueOn: string | null;
  state: SecurityTaskState;
  openFindings: {id: string; title: string; severity: FindingSeverity}[];
  gaps: SecurityTaskGap[];
  createdAt: Date;
  updatedAt: Date;
};

export type CriticalNoticeView = {
  id: string;
  title: string;
  externalId: string | null;
  sourceUrl: string | null;
  /** The entity's applications it affects, each with the remediation assigned on the notice (or the gap). */
  apps: {appId: string; name: string; status: MatchStatus; assignee: {id: string; name: string} | null; gap: NoticeRemediationGap | null}[];
};

/**
 * The critical notices, and when the source behind them (OSV.dev) last answered for the entity's applications: no
 * notice only means something while that source is current. No application it checks means the entity is not monitored.
 */
export type SecurityOverview = {tasks: SecurityTaskView[]; results: SecurityResultView[]; notices: CriticalNoticeView[]; noticeSource: MonitoringSource};

export type SecurityTaskInput = {ownerUserId?: unknown; cadenceMonths?: unknown; evidenceIds?: unknown};

type TaskRow = typeof securityTasks.$inferSelect;

const TASK_NOT_FOUND = 'Evidence task not found';
const IN_WRITE = {isLocked: true};
const CONTROLS = PACKS[PACK_KEY.cimaCyber2023].controls;

/** How the pack covers an area's control, by the latest pack definition. */
export function coverageOf(area: SecurityArea): ControlCoverage | null {
  return CONTROLS.find((control) => control.controlRef === SECURITY_AREA_CONTROL[area])?.coverage ?? null;
}

/** "R2 9.1(h)": the verified clause that sets an area's cadence, if one does. */
export function clauseCadenceLabel(area: SecurityArea): string | null {
  const clause = SECURITY_CLAUSE_CADENCE[area];
  return clause ? `${clause.sourceId} ${clause.clauseRef}` : null;
}

/** The signed-in person behind a decision (setting or approving a policy cadence): never an API key. */
function person(actor: Actor, decision: string): {userId: string; name: string} {
  if (!actor.userId) {
    throw new ForbiddenError(`Only a person signed in to App Register can ${decision}: a script or an API key cannot`);
  }
  return {userId: actor.userId, name: actor.name};
}

export async function recordSecurityEvent(
  tx: AppDatabase,
  workspaceId: string,
  event: {action: AuditAction; subjectKind: typeof AUDIT_SUBJECT.securityTask | typeof AUDIT_SUBJECT.legalEntity; subjectId: string; fromValue?: string | null; toValue?: string | null; note?: string | null},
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

/** The role check a write makes again inside its transaction, and the entity, which must not be archived. */
export async function openSecurityEntity(tx: AppDatabase, workspaceId: string, entityId: string, caller: EntityCaller, action: EntityAction) {
  await assertEntityAccess(tx, workspaceId, entityId, caller, action, IN_WRITE);
  const [entity] = await tx.select().from(legalEntities).where(and(eq(legalEntities.workspaceId, workspaceId), eq(legalEntities.id, entityId)));
  if (entity.archivedAt) {
    throw new ValidationError('This legal entity is archived: its technical security evidence can no longer be changed');
  }
  return entity;
}

async function entityRow(db: AppDatabase, workspaceId: string, entityId: string) {
  const [entity] = isUuid(entityId) ? await db.select().from(legalEntities).where(and(eq(legalEntities.workspaceId, workspaceId), eq(legalEntities.id, entityId))) : [];
  if (!entity) {
    throw new NotFoundError('Legal entity not found');
  }
  return entity;
}

const latestDay = (days: string[]) => days.reduce<string | null>((latest, day) => (latest === null || day > latest ? day : latest), null);

/**
 * T07: failed while a finding from its results is open; stale past its cadence in force, or when its only evidence has
 * expired; a gap when never evidenced; else current.
 */
function stateOf(openFindings: number, dueOn: string | null, hasExpiredEvidence: boolean, today: string): SecurityTaskState {
  if (openFindings > 0) {
    return SECURITY_TASK_STATE.failed;
  }
  if (dueOn === null) {
    return hasExpiredEvidence ? SECURITY_TASK_STATE.stale : SECURITY_TASK_STATE.noEvidence;
  }
  return dueOn < today ? SECURITY_TASK_STATE.stale : SECURITY_TASK_STATE.current;
}

export async function taskViews(db: AppDatabase, workspaceId: string, entityId: string, today: string, ids?: string[]): Promise<{tasks: SecurityTaskView[]; results: SecurityResultView[]}> {
  const rows = await db
    .select({task: securityTasks, ownerName: users.name, ownerIsMember: memberships.userId})
    .from(securityTasks)
    .leftJoin(users, eq(users.id, securityTasks.ownerUserId))
    .leftJoin(memberships, and(eq(memberships.userId, securityTasks.ownerUserId), eq(memberships.workspaceId, workspaceId)))
    .where(and(eq(securityTasks.workspaceId, workspaceId), eq(securityTasks.entityId, entityId), ...(ids ? [inArray(securityTasks.id, ids)] : [])));
  const taskIds = rows.map((row) => row.task.id);
  const [results, links, versions, open] = taskIds.length
    ? await Promise.all([
        db
          .select()
          .from(securityResults)
          .where(and(eq(securityResults.workspaceId, workspaceId), inArray(securityResults.taskId, taskIds)))
          .orderBy(desc(securityResults.performedOn), desc(securityResults.createdAt)),
        db
          .select({taskId: securityTaskEvidence.taskId, id: evidenceItems.id, title: evidenceItems.title})
          .from(securityTaskEvidence)
          .innerJoin(evidenceItems, eq(evidenceItems.id, securityTaskEvidence.evidenceId))
          .where(and(eq(securityTaskEvidence.workspaceId, workspaceId), inArray(securityTaskEvidence.taskId, taskIds), isNull(evidenceItems.archivedAt))),
        db
          .select({
            evidenceId: evidenceVersions.evidenceId,
            kind: evidenceVersions.kind,
            collectedOn: evidenceVersions.collectedOn,
            expiresOn: evidenceVersions.expiresOn,
            scanStatus: evidenceVersions.scanStatus,
            filesDeletedAt: evidenceVersions.filesDeletedAt,
            reviewedAt: evidenceVersions.reviewedAt,
          })
          .from(evidenceVersions)
          .where(and(eq(evidenceVersions.workspaceId, workspaceId), eq(evidenceVersions.entityId, entityId)))
          .orderBy(desc(evidenceVersions.version)),
        db
          .select({taskId: securityResults.taskId, id: findings.id, title: findings.title, severity: findings.severity})
          .from(securityResults)
          .innerJoin(findings, eq(findings.id, securityResults.findingId))
          .where(and(eq(securityResults.workspaceId, workspaceId), inArray(securityResults.taskId, taskIds), eq(findings.status, FINDING_STATUS.open))),
      ])
    : [[], [], [], []];
  // Versions come newest first: the first seen for each record is its current version.
  const current = new Map<string, (typeof versions)[number]>();
  for (const version of versions) {
    if (!current.has(version.evidenceId)) {
      current.set(version.evidenceId, version);
    }
  }
  const areaOf = new Map(rows.map((row) => [row.task.id, row.task.area]));
  const tasks = rows
    .map(({task, ownerName, ownerIsMember}): SecurityTaskView => {
      const isExternalOnly = coverageOf(task.area) === CONTROL_COVERAGE.externalEvidence;
      const evidence = links
        .filter((link) => link.taskId === task.id && current.has(link.id))
        .map((link) => {
          const version = current.get(link.id)!;
          return {id: link.id, title: link.title, collectedOn: version.collectedOn, expiresOn: version.expiresOn, state: versionState(version, today), isReviewed: version.reviewedAt !== null};
        })
        .sort((a, b) => a.title.localeCompare(b.title));
      // Only a person's review lets evidence count, and only until it expires; only a passing result evidences a task, and
      // only where more than outside evidence can satisfy its control. An older result can never make a task healthier.
      const reviewed = evidence.filter((item) => item.isReviewed && item.state !== EVIDENCE_STATE.missing);
      const unexpired = reviewed.filter((item) => item.state !== EVIDENCE_STATE.stale);
      const passed = isExternalOnly ? [] : results.filter((result) => result.taskId === task.id && result.result === SECURITY_RESULT.pass);
      const lastEvidencedOn = latestDay([...passed.map((result) => result.performedOn), ...unexpired.map((item) => item.collectedOn)]);
      const dueOn = lastEvidencedOn === null ? null : addMonthsIso(lastEvidencedOn, task.cadenceInForceMonths);
      const openFindings = [...new Map(open.filter((row) => row.taskId === task.id).map((row) => [row.id, {id: row.id, title: row.title, severity: row.severity}])).values()];
      const owner = task.ownerUserId && ownerName && ownerIsMember ? {id: task.ownerUserId, name: ownerName} : null;
      const gaps: [boolean, SecurityTaskGap][] = [
        [owner === null, SECURITY_TASK_GAP.owner],
        [task.cadenceBasis === CADENCE_BASIS.policy && task.cadenceApprovedAt === null, SECURITY_TASK_GAP.cadenceUnapproved],
      ];
      return {
        id: task.id,
        entityId: task.entityId,
        area: task.area,
        controlRef: SECURITY_AREA_CONTROL[task.area],
        coverage: coverageOf(task.area),
        isExternalOnly,
        cadenceMonths: task.cadenceMonths,
        cadenceBasis: task.cadenceBasis,
        cadenceInForceMonths: task.cadenceInForceMonths,
        cadenceClause: task.cadenceBasis === CADENCE_BASIS.clause ? clauseCadenceLabel(task.area) : null,
        cadenceSetByUserId: task.cadenceSetByUserId,
        cadenceSetByName: task.cadenceSetByName,
        cadenceApprovedByName: task.cadenceApprovedByName,
        cadenceApprovedAt: task.cadenceApprovedAt,
        owner,
        evidence,
        lastEvidencedOn,
        dueOn,
        state: stateOf(openFindings.length, dueOn, reviewed.length > unexpired.length, today),
        openFindings,
        gaps: gaps.filter(([isMissing]) => isMissing).map(([, gap]) => gap),
        createdAt: task.createdAt,
        updatedAt: task.updatedAt,
      };
    })
    .sort((a, b) => SECURITY_AREAS.indexOf(a.area) - SECURITY_AREAS.indexOf(b.area));
  return {
    tasks,
    results: results.map((row) => ({
      id: row.id,
      taskId: row.taskId,
      area: areaOf.get(row.taskId)!,
      tool: row.tool,
      reference: row.reference,
      scope: row.scope,
      performedOn: row.performedOn,
      result: row.result,
      severity: row.severity,
      remediation: row.remediation,
      findingId: row.findingId,
      isRetest: row.isRetest,
      importedByName: row.importedByName,
      createdAt: row.createdAt,
    })),
  };
}

/**
 * T07: the critical dependency notices (OSV advisories) on the entity's applications, still open for at least one of
 * them, each app with who is assigned to remediate it. Archived applications and removed assets are left out.
 */
async function criticalNotices(db: AppDatabase, workspaceId: string, entityId: string): Promise<CriticalNoticeView[]> {
  const rows = await db
    .select({
      noticeId: notices.id,
      title: notices.title,
      externalId: notices.externalId,
      sourceUrl: notices.sourceUrl,
      appId: apps.id,
      appName: apps.name,
      status: appNoticeMatches.status,
      assigneeId: appNoticeMatches.assigneeId,
      assigneeName: people.name,
      assigneeStatus: people.status,
    })
    .from(appNoticeMatches)
    .innerJoin(notices, eq(notices.id, appNoticeMatches.noticeId))
    .innerJoin(apps, eq(apps.id, appNoticeMatches.appId))
    .innerJoin(entityAssets, and(eq(entityAssets.appId, apps.id), eq(entityAssets.entityId, entityId), isNull(entityAssets.removedAt)))
    .leftJoin(people, eq(people.id, appNoticeMatches.assigneeId))
    .where(
      and(
        eq(appNoticeMatches.workspaceId, workspaceId),
        eq(notices.source, NOTICE_SOURCE.osv),
        eq(notices.severity, NOTICE_SEVERITY.critical),
        isNull(appNoticeMatches.resolvedAt),
        ne(appNoticeMatches.status, MATCH_STATUS.handled),
        isNull(apps.archivedAt),
      ),
    )
    .orderBy(asc(notices.title), asc(apps.name));
  const byNotice = new Map<string, CriticalNoticeView>();
  for (const row of rows) {
    const notice = byNotice.get(row.noticeId) ?? {id: row.noticeId, title: row.title, externalId: row.externalId, sourceUrl: row.sourceUrl, apps: []};
    const hasLeft = row.assigneeStatus === PERSON_STATUS.left;
    const assignee = row.assigneeId && row.assigneeName && !hasLeft ? {id: row.assigneeId, name: row.assigneeName} : null;
    const gap = row.assigneeId === null ? NOTICE_REMEDIATION_GAP.unassigned : hasLeft ? NOTICE_REMEDIATION_GAP.assigneeLeft : null;
    if (!notice.apps.some((app) => app.appId === row.appId)) {
      notice.apps.push({appId: row.appId, name: row.appName, status: row.status as MatchStatus, assignee, gap});
    }
    byNotice.set(row.noticeId, notice);
  }
  return [...byNotice.values()];
}

/** OSV.dev, the source of critical dependency notices, as it stands for the entity's applications only. */
async function noticeSourceOf(db: AppDatabase, workspaceId: string, entityId: string): Promise<MonitoringSource> {
  const linked = await db
    .select({appId: entityAssets.appId})
    .from(entityAssets)
    .where(and(eq(entityAssets.workspaceId, workspaceId), eq(entityAssets.entityId, entityId), isNull(entityAssets.removedAt)));
  const sources = await listMonitoringSources(db, workspaceId, [...new Set(linked.map((row) => row.appId))]);
  return sources.find((source) => source.id === MONITORING_SOURCE_ID.osv)!;
}

/**
 * The entity's evidence tasks (in area order), its imported results (newest first), critical dependency notices and the
 * source behind them. Callers check read access first.
 */
export async function getSecurityOverview(db: AppDatabase, workspaceId: string, entityId: string, now = new Date()): Promise<SecurityOverview> {
  const entity = await entityRow(db, workspaceId, entityId);
  const {tasks, results} = await taskViews(db, workspaceId, entityId, todayIn(entity.timeZone, now));
  return {tasks, results, notices: await criticalNotices(db, workspaceId, entityId), noticeSource: await noticeSourceOf(db, workspaceId, entityId)};
}

export async function getSecurityTask(db: AppDatabase, workspaceId: string, entityId: string, taskId: string, now = new Date()): Promise<SecurityTaskView> {
  const entity = await entityRow(db, workspaceId, entityId);
  const [task] = isUuid(taskId) ? (await taskViews(db, workspaceId, entityId, todayIn(entity.timeZone, now), [taskId])).tasks : [];
  if (!task) {
    throw new NotFoundError(TASK_NOT_FOUND);
  }
  return task;
}

/** A repeated write answers with the task as it is now (`replayBody`), found by its id alone. */
export async function getSecurityTaskById(db: AppDatabase, workspaceId: string, taskId: string): Promise<SecurityTaskView> {
  const [row] = isUuid(taskId) ? await db.select({entityId: securityTasks.entityId}).from(securityTasks).where(and(eq(securityTasks.workspaceId, workspaceId), eq(securityTasks.id, taskId))) : [];
  if (!row) {
    throw new NotFoundError(TASK_NOT_FOUND);
  }
  return getSecurityTask(db, workspaceId, row.entityId, taskId);
}

/**
 * AC1: the compliance owner or a contributor, signed in, sets up one evidence task for each area that has none. An area a
 * verified clause sets a cadence for takes it; every other area proposes the product default as policy, set by that
 * person, which counts once someone else approves it (until then the default is in force). An API key cannot (403), so
 * every policy has a setter who can never approve it. Nothing left to set up is a 400.
 */
export async function setUpSecurityTasks(db: AppDatabase, workspaceId: string, entityId: string, actor: Actor, caller: EntityCaller, now = new Date()): Promise<SecurityTaskView[]> {
  const setter = person(actor, 'set up evidence tasks');
  await db.transaction(async (tx) => {
    await openSecurityEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    const existing = await tx.select({area: securityTasks.area}).from(securityTasks).where(and(eq(securityTasks.workspaceId, workspaceId), eq(securityTasks.entityId, entityId))).for('update');
    const missing = SECURITY_AREAS.filter((area) => !existing.some((row) => row.area === area));
    if (missing.length === 0) {
      throw new ValidationError('Every area already has an evidence task');
    }
    await tx.insert(securityTasks).values(
      missing.map((area) => {
        const clause = SECURITY_CLAUSE_CADENCE[area];
        return {
          id: newId(),
          workspaceId,
          entityId,
          area,
          cadenceMonths: clause?.months ?? SECURITY_POLICY_DEFAULT_MONTHS,
          cadenceBasis: clause ? CADENCE_BASIS.clause : CADENCE_BASIS.policy,
          cadenceInForceMonths: clause?.months ?? SECURITY_POLICY_DEFAULT_MONTHS,
          cadenceSetByUserId: clause ? null : setter.userId,
          cadenceSetByName: clause ? null : setter.name,
          createdAt: now,
          updatedAt: now,
        };
      }),
    );
    await recordSecurityEvent(tx, workspaceId, {action: AUDIT_ACTION.securityTasksSetUp, subjectKind: AUDIT_SUBJECT.legalEntity, subjectId: entityId, toValue: String(missing.length)}, actor, now);
  });
  return (await getSecurityOverview(db, workspaceId, entityId, now)).tasks;
}

function cadenceMonthsOf(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > SECURITY_CADENCE_MONTHS_MAX) {
    throw new ValidationError(`cadenceMonths must be a whole number of months from 1 to ${SECURITY_CADENCE_MONTHS_MAX}`);
  }
  return value;
}

/** The entity's evidence records named by id, not archived; anything else is a 400. */
async function evidenceIdsOf(db: AppDatabase, workspaceId: string, entityId: string, value: unknown): Promise<string[]> {
  if (!Array.isArray(value) || value.some((id) => typeof id !== 'string') || value.length > EVIDENCE_LINKS_MAX) {
    throw new ValidationError(`evidenceIds must be a list of at most ${EVIDENCE_LINKS_MAX} ids`);
  }
  const ids = [...new Set(value as string[])];
  const known = ids.filter(isUuid);
  const rows = known.length
    ? await db
        .select({id: evidenceItems.id})
        .from(evidenceItems)
        .where(and(eq(evidenceItems.workspaceId, workspaceId), eq(evidenceItems.entityId, entityId), isNull(evidenceItems.archivedAt), inArray(evidenceItems.id, known)))
    : [];
  if (rows.length !== ids.length) {
    throw new ValidationError('evidenceIds must be evidence of this legal entity that is not archived');
  }
  return rows.map((row) => row.id).sort();
}

/**
 * A cadence and its basis: the clause's own months keep the clause (and are in force at once); a policy may only be more
 * frequent than a clause asks, never less, and comes into force once someone other than the person who set it approves
 * it. Until then the cadence in force stays as it was.
 */
function cadenceChange(task: TaskRow, months: number, actor: Actor) {
  const clause = SECURITY_CLAUSE_CADENCE[task.area];
  if (clause && months > clause.months) {
    throw new ValidationError(`${clauseCadenceLabel(task.area)} asks for at least every ${clause.months} months: a policy can only be more frequent`);
  }
  const isClause = clause?.months === months;
  // A policy cadence is a decision someone else approves, so a key cannot set one (nor then approve it as its owner).
  const setter = isClause ? null : person(actor, 'set a policy cadence');
  return {
    cadenceMonths: months,
    cadenceBasis: isClause ? CADENCE_BASIS.clause : CADENCE_BASIS.policy,
    cadenceInForceMonths: isClause ? months : task.cadenceInForceMonths,
    cadenceSetByUserId: setter?.userId ?? null,
    cadenceSetByName: setter?.name ?? null,
    cadenceApprovedByUserId: null,
    cadenceApprovedByName: null,
    cadenceApprovedAt: null,
  };
}

async function lockedTask(tx: AppDatabase, workspaceId: string, entityId: string, taskId: string): Promise<TaskRow> {
  const [row] = isUuid(taskId)
    ? await tx
        .select()
        .from(securityTasks)
        .where(and(eq(securityTasks.workspaceId, workspaceId), eq(securityTasks.entityId, entityId), eq(securityTasks.id, taskId)))
        .for('update')
    : [];
  if (!row) {
    throw new NotFoundError(TASK_NOT_FOUND);
  }
  return row;
}

const joined = (values: string[]) => (values.length ? values.join(' ') : null);

/**
 * Changes the fields sent of a task (a field left out keeps its value): its owner, its cadence in months (a new policy
 * cadence waits for approval again) and the vault evidence linked to it. One audit event per changed field, with the
 * earlier and new value.
 */
export async function updateSecurityTask(db: AppDatabase, workspaceId: string, entityId: string, taskId: string, input: SecurityTaskInput, actor: Actor, caller: EntityCaller, now = new Date()): Promise<SecurityTaskView> {
  await db.transaction(async (tx) => {
    await openSecurityEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    const task = await lockedTask(tx, workspaceId, entityId, taskId);
    const ownerUserId = input.ownerUserId === undefined ? undefined : await memberId(tx, workspaceId, input.ownerUserId);
    const months = input.cadenceMonths === undefined ? undefined : cadenceMonthsOf(input.cadenceMonths);
    const evidenceIds = input.evidenceIds === undefined ? undefined : await evidenceIdsOf(tx, workspaceId, entityId, input.evidenceIds);
    const linked = (await tx.select({id: securityTaskEvidence.evidenceId}).from(securityTaskEvidence).where(eq(securityTaskEvidence.taskId, taskId))).map((row) => row.id).sort();
    const changes: {note: string; from: string | null; to: string | null}[] = [];
    if (ownerUserId !== undefined && ownerUserId !== task.ownerUserId) {
      changes.push({note: 'ownerUserId', from: task.ownerUserId, to: ownerUserId});
      await tx.update(securityTasks).set({ownerUserId, updatedAt: now}).where(eq(securityTasks.id, taskId));
    }
    if (months !== undefined && months !== task.cadenceMonths) {
      const cadence = cadenceChange(task, months, actor);
      changes.push({note: 'cadenceMonths', from: String(task.cadenceMonths), to: String(months)});
      if (cadence.cadenceBasis !== task.cadenceBasis) {
        changes.push({note: 'cadenceBasis', from: task.cadenceBasis, to: cadence.cadenceBasis});
      }
      await tx.update(securityTasks).set({...cadence, updatedAt: now}).where(eq(securityTasks.id, taskId));
    }
    if (evidenceIds !== undefined && joined(evidenceIds) !== joined(linked)) {
      changes.push({note: 'evidenceIds', from: joined(linked), to: joined(evidenceIds)});
      await tx.delete(securityTaskEvidence).where(eq(securityTaskEvidence.taskId, taskId));
      if (evidenceIds.length > 0) {
        await tx.insert(securityTaskEvidence).values(evidenceIds.map((evidenceId) => ({id: newId(), workspaceId, entityId, taskId, evidenceId, createdAt: now})));
      }
      await tx.update(securityTasks).set({updatedAt: now}).where(eq(securityTasks.id, taskId));
    }
    for (const change of changes) {
      await recordSecurityEvent(tx, workspaceId, {action: AUDIT_ACTION.securityTaskChanged, subjectKind: AUDIT_SUBJECT.securityTask, subjectId: taskId, note: change.note, fromValue: change.from, toValue: change.to}, actor, now);
    }
  });
  return getSecurityTask(db, workspaceId, entityId, taskId, now);
}

/**
 * AC1: the compliance owner or an independent reviewer (or an Admin), signed in, approves a task's policy cadence, which
 * then comes into force; never the person who set it (403). A clause cadence needs no approval, and approving one
 * already approved is a 400.
 */
export async function approveSecurityCadence(db: AppDatabase, workspaceId: string, entityId: string, taskId: string, actor: Actor, caller: EntityCaller, now = new Date()): Promise<SecurityTaskView> {
  const approver = person(actor, 'approve a cadence');
  await db.transaction(async (tx) => {
    await openSecurityEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.approve);
    const task = await lockedTask(tx, workspaceId, entityId, taskId);
    if (task.cadenceBasis === CADENCE_BASIS.clause) {
      throw new ValidationError(`This cadence cites ${clauseCadenceLabel(task.area)}: there is no policy to approve`);
    }
    if (task.cadenceApprovedAt) {
      throw new ValidationError('This policy cadence is already approved');
    }
    if (task.cadenceSetByUserId === approver.userId) {
      throw new ForbiddenError('You set this cadence: someone else must approve it');
    }
    await tx
      .update(securityTasks)
      .set({cadenceApprovedByUserId: approver.userId, cadenceApprovedByName: approver.name, cadenceApprovedAt: now, cadenceInForceMonths: task.cadenceMonths, updatedAt: now})
      .where(eq(securityTasks.id, taskId));
    await recordSecurityEvent(tx, workspaceId, {action: AUDIT_ACTION.securityCadenceApproved, subjectKind: AUDIT_SUBJECT.securityTask, subjectId: taskId, toValue: String(task.cadenceMonths)}, actor, now);
  });
  return getSecurityTask(db, workspaceId, entityId, taskId, now);
}
