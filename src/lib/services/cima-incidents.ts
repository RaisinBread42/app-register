import {and, asc, desc, eq, inArray, isNull} from 'drizzle-orm';
import {
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  CIMA_INCIDENT_AFFECTED_KIND,
  CIMA_INCIDENT_AFFECTED_KINDS,
  CIMA_INCIDENT_AFFECTED_MAX,
  CIMA_INCIDENT_CHECK,
  CIMA_INCIDENT_CHECK_STATUS,
  CIMA_INCIDENT_CHECK_STATUSES,
  CIMA_INCIDENT_CHECKS,
  CIMA_INCIDENT_CORRECTION_FIELD,
  CIMA_INCIDENT_MATERIALITIES,
  CIMA_INCIDENT_REASON_MAX_LENGTH,
  CIMA_INCIDENT_SEVERITIES,
  CIMA_INCIDENT_TEXT_MAX_LENGTH,
  CIMA_INCIDENT_TITLE_MAX_LENGTH,
  CIMA_NOTIFICATION_SOURCE,
  ENTITY_ACTION,
  ENTITY_ROLE,
  NOTIFICATION_CLOCK,
  NOTIFICATION_KIND,
  NOTIFICATION_KINDS,
  NOTIFICATION_METHODS,
  NOTIFICATION_STATUS,
  PERSON_STATUS,
  PRODUCT_NAME,
  cimaIncidentRoute,
  type AuditAction,
  type EntityAction,
  type IncidentAffectedKind,
  type IncidentCheck,
  type IncidentCheckStatus,
  type IncidentCorrectionField,
  type IncidentMateriality,
  type IncidentSeverity,
  type NotificationClock,
  type NotificationKind,
  type NotificationMethod,
  type NotificationStatus,
  CIMA_INCIDENT_MATERIALITY,
  NOTIFIABLE_MATERIALITIES,
} from '@/lib/constants';
import {clockStart, isCheckResolved, isNotifiable, needsUrgentReview, notificationClock, notificationDeadline} from '@/lib/cima-incidents';
import {instantFromLocal, localDateTimeIn} from '@/lib/contract-dates';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {
  apps,
  auditEvents,
  cimaIncidentAffected,
  cimaIncidentChronology,
  cimaIncidentCorrections,
  cimaIncidentNotifications,
  cimaIncidents,
  legalEntities,
  legalEntityRoles,
  memberships,
  people,
  users,
} from '@/lib/db/schema';
import type {EmailPort} from '@/lib/email';
import {MATERIALITY_LABEL, SEVERITY_LABEL} from '@/lib/ui/cima-incidents';
import {SYSTEM_ACTOR, actorColumns, type Actor} from './actor';
import {ForbiddenError, NotFoundError, ValidationError} from './errors';
import {assertEntityAccess, type EntityCaller, type NamedRef} from './legal-entities';
import {atMost, isPlainObject, optionalLine, optionalText, requiredText} from './validation';

/**
 * [100] CIMA incidents and regulator notification (spec F09, T09; R1v2 §8, R2 §7.2.4, §7.2.5 and §16). Every incident
 * belongs to a workspace and a legal entity, and every change is an audit event whose note names fields, never their
 * values: an incident's text may hold personal data, so it is never logged or put in an email. App Register never
 * sends a notification to CIMA: it drafts one, a person approves it, sends it themselves and records when and how.
 */

export type CheckView = {status: IncidentCheckStatus; note: string | null};
export type AffectedView = {id: string; kind: IncidentAffectedKind; appId: string | null; name: string};
export type ChronologyView = {id: string; occurredAt: Date; description: string; recordedBy: string; createdAt: Date};
export type CorrectionView = {id: string; field: IncidentCorrectionField; fromValue: string; toValue: string; reason: string; recordedBy: string; createdAt: Date};
export type NotificationView = {
  id: string;
  kind: NotificationKind;
  status: NotificationStatus;
  body: string;
  draftedBy: string;
  approvedBy: string | null;
  approvedAt: Date | null;
  sentAt: Date | null;
  sentMethod: NotificationMethod | null;
  sentRecordedBy: string | null;
  /** When the send was recorded in App Register (the sent time is what the person said). */
  sentRecordedAt: Date | null;
  createdAt: Date;
};

export type IncidentSummary = {
  id: string;
  entityId: string;
  title: string;
  /** The original discovery time: kept as first recorded. */
  discoveredAt: Date;
  /** The earliest discovery time any correction gave. */
  correctedDiscoveredAt: Date | null;
  /** When the clock started: the earliest of the original and every correction. */
  clockStartAt: Date;
  /** The notification deadline: 72 hours after the clock started (R1v2 8.1). */
  deadline: Date;
  severity: IncidentSeverity;
  materiality: IncidentMateriality;
  needsUrgentReview: boolean;
  clock: NotificationClock;
  owner: NamedRef | null;
  alertedAt: Date | null;
  /** Set when it was reclassified not material after the limit had passed with nothing sent: it stays overdue. */
  missedAt: Date | null;
  closedAt: Date | null;
};

export type IncidentView = IncidentSummary & {
  impact: string | null;
  response: string | null;
  recovery: string | null;
  findings: string | null;
  checks: Record<IncidentCheck, CheckView>;
  affected: AffectedView[];
  chronology: ChronologyView[];
  corrections: CorrectionView[];
  notifications: NotificationView[];
  /** It should have alerted (material or potentially material), but no compliance owner holds a role to email. */
  hasNoOneToAlert: boolean;
  createdAt: Date;
  updatedAt: Date;
};

type IncidentRow = typeof cimaIncidents.$inferSelect;

const INCIDENT_NOT_FOUND = 'Incident not found';
const NOTIFICATION_NOT_FOUND = 'Notification not found';
const IN_WRITE = {isLocked: true};
/** The narrative fields a change can set, by their API names, in the order the audit note lists them. */
const TEXT_FIELDS = ['impact', 'response', 'recovery', 'findings'] as const;
/** Its change is its own audit event (a classification), not part of a general change. */
const MATERIALITY_COLUMN: keyof IncidentRow = 'materiality';
/** Each recovery check's columns. */
const CHECK_COLUMNS = {
  [CIMA_INCIDENT_CHECK.systemsRecovery]: {status: 'systemsRecoveryCheck', note: 'systemsRecoveryNote'},
  [CIMA_INCIDENT_CHECK.integrity]: {status: 'integrityCheck', note: 'integrityNote'},
  [CIMA_INCIDENT_CHECK.dataRecovery]: {status: 'dataRecoveryCheck', note: 'dataRecoveryNote'},
} as const satisfies Record<IncidentCheck, {status: keyof IncidentRow; note: keyof IncidentRow}>;

function oneOf<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new ValidationError(`${label} must be one of: ${allowed.join(', ')}`);
  }
  return value as T;
}

const longText = (value: unknown, label: string) => {
  const text = optionalText(value, label);
  return text === null ? null : atMost(text, CIMA_INCIDENT_TEXT_MAX_LENGTH, label);
};

function title(value: unknown): string {
  const text = optionalLine(value, 'title', CIMA_INCIDENT_TITLE_MAX_LENGTH);
  if (!text) {
    throw new ValidationError('Title is required');
  }
  return text;
}

/**
 * A time from the API: only a wall-clock `YYYY-MM-DDTHH:mm` on the entity's clock (no offset, no Z), a real date and
 * time. Never in the future: an incident cannot be found, or something happen, after now.
 */
function pastInstant(value: unknown, label: string, timeZone: string, now: Date): Date {
  const instant = instantFromLocal(requiredText(value, label), timeZone);
  if (!instant) {
    throw new ValidationError(`${label[0].toUpperCase()}${label.slice(1)} must be a date and time, such as 2026-12-01T10:00 (${timeZone})`);
  }
  if (instant > now) {
    throw new ValidationError(`${label[0].toUpperCase()}${label.slice(1)} cannot be in the future`);
  }
  return instant;
}

async function recordEvent(
  tx: AppDatabase,
  workspaceId: string,
  event: {action: AuditAction; subjectKind: typeof AUDIT_SUBJECT.cimaIncident | typeof AUDIT_SUBJECT.incidentNotification; subjectId: string; fromValue?: string | null; toValue?: string | null; note?: string | null},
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

/** The entity, checked again inside the write, and refused once archived. */
async function openEntity(tx: AppDatabase, workspaceId: string, entityId: string, caller: EntityCaller, action: EntityAction) {
  await assertEntityAccess(tx, workspaceId, entityId, caller, action, IN_WRITE);
  const [entity] = await tx.select().from(legalEntities).where(and(eq(legalEntities.workspaceId, workspaceId), eq(legalEntities.id, entityId)));
  if (entity.archivedAt) {
    throw new ValidationError('This legal entity is archived: its incidents can no longer be changed');
  }
  return entity;
}

/** The incident of this entity, locked for the write; another entity's incident is not found. */
async function lockedIncident(tx: AppDatabase, workspaceId: string, entityId: string, incidentId: string): Promise<IncidentRow> {
  const [row] = isUuid(incidentId)
    ? await tx
        .select()
        .from(cimaIncidents)
        .where(and(eq(cimaIncidents.workspaceId, workspaceId), eq(cimaIncidents.entityId, entityId), eq(cimaIncidents.id, incidentId)))
        .for('no key update')
    : [];
  if (!row) {
    throw new NotFoundError(INCIDENT_NOT_FOUND);
  }
  return row;
}

function assertOpen(row: IncidentRow): void {
  if (row.closedAt) {
    throw new ValidationError('This incident is closed: it can no longer be changed');
  }
}

/** The owner, an active person of this workspace; null clears it. */
async function ownerId(tx: AppDatabase, workspaceId: string, value: unknown): Promise<string | null> {
  if (value === null || value === '') {
    return null;
  }
  if (typeof value !== 'string' || !isUuid(value)) {
    throw new ValidationError('Owner must be a person id');
  }
  const [person] = await tx
    .select({id: people.id})
    .from(people)
    .where(and(eq(people.workspaceId, workspaceId), eq(people.id, value.toLowerCase()), eq(people.status, PERSON_STATUS.active)));
  if (!person) {
    throw new ValidationError('Owner must be an active person in this workspace');
  }
  return person.id;
}

type AffectedInput = {kind: IncidentAffectedKind; appId: string | null; name: string};

/** `affected`: a list of `{ kind, appId }` (an application from the register) or `{ kind, name }`; it replaces the list. */
async function affectedItems(tx: AppDatabase, workspaceId: string, value: unknown): Promise<AffectedInput[]> {
  if (!Array.isArray(value) || value.length > CIMA_INCIDENT_AFFECTED_MAX || !value.every(isPlainObject)) {
    throw new ValidationError(`Affected must be a list of at most ${CIMA_INCIDENT_AFFECTED_MAX} assets and providers`);
  }
  const appIds = value.map((item) => item.appId).filter((id): id is string => typeof id === 'string');
  if (appIds.some((id) => !isUuid(id))) {
    throw new ValidationError('An affected application must be an application id');
  }
  const found = appIds.length ? await tx.select({id: apps.id, name: apps.name}).from(apps).where(and(eq(apps.workspaceId, workspaceId), inArray(apps.id, appIds))) : [];
  return value.map((item) => {
    const kind = oneOf(item.kind, CIMA_INCIDENT_AFFECTED_KINDS, 'Affected kind');
    if (item.appId !== undefined && item.appId !== null) {
      const app = found.find((row) => row.id === String(item.appId).toLowerCase());
      if (!app || kind !== CIMA_INCIDENT_AFFECTED_KIND.asset) {
        throw new ValidationError('An affected application must be an asset from this workspace');
      }
      return {kind, appId: app.id, name: app.name};
    }
    const name = optionalLine(item.name, 'affected name', CIMA_INCIDENT_TITLE_MAX_LENGTH);
    if (!name) {
      throw new ValidationError('Each affected item needs an application or a name');
    }
    return {kind, appId: null, name};
  });
}

async function replaceAffected(tx: AppDatabase, workspaceId: string, incident: Pick<IncidentRow, 'id' | 'entityId'>, items: AffectedInput[]): Promise<void> {
  await tx.delete(cimaIncidentAffected).where(eq(cimaIncidentAffected.incidentId, incident.id));
  if (items.length > 0) {
    await tx.insert(cimaIncidentAffected).values(items.map((item) => ({id: newId(), workspaceId, incidentId: incident.id, entityId: incident.entityId, ...item})));
  }
}

/** The recovery checks sent: `{ systemsRecovery: { status, note } }` and so on; a check left out keeps its value. */
function checkColumns(value: unknown, row: IncidentRow | null): Partial<IncidentRow> {
  if (!isPlainObject(value)) {
    throw new ValidationError('Checks must be an object');
  }
  const columns: Partial<Record<keyof IncidentRow, unknown>> = {};
  for (const check of CIMA_INCIDENT_CHECKS) {
    const sent = value[check];
    if (sent === undefined) {
      continue;
    }
    if (!isPlainObject(sent)) {
      throw new ValidationError(`Check ${check} must be an object with a status`);
    }
    const status = oneOf(sent.status, CIMA_INCIDENT_CHECK_STATUSES, `Check ${check}`);
    const note = sent.note === undefined && row ? (row[CHECK_COLUMNS[check].note] as string | null) : longText(sent.note, `${check} note`);
    if (status === CIMA_INCIDENT_CHECK_STATUS.notApplicable && !note) {
      throw new ValidationError(`Say why the ${check} check does not apply: a note is required`);
    }
    columns[CHECK_COLUMNS[check].status] = status;
    columns[CHECK_COLUMNS[check].note] = note;
  }
  return columns as Partial<IncidentRow>;
}

/**
 * Whether the change raises the immediate alert: it is now material or potentially material and no alert has gone yet.
 * The email goes after the change commits (`sendIncidentAlert`), and only a sent email sets `alertedAt`.
 */
function isAlertDue(row: Pick<IncidentRow, 'alertedAt' | 'closedAt'>, materiality: IncidentMateriality): boolean {
  return !row.alertedAt && !row.closedAt && isNotifiable(materiality);
}

/** A write's answer: the incident's id, and whether it raised the immediate alert. */
export type IncidentWrite = {id: string; isAlertRaised: boolean};

/**
 * Someone who may record on the entity records an incident (AC1): its title and discovery time are required; severity
 * and materiality start unknown unless given. The discovery time is in the entity's time zone unless it names an offset.
 */
export async function recordIncident(db: AppDatabase, workspaceId: string, entityId: string, input: Record<string, unknown>, actor: Actor, caller: EntityCaller, now = new Date()): Promise<IncidentWrite> {
  const id = newId();
  return db.transaction(async (tx) => {
    const entity = await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    const severity = input.severity === undefined ? undefined : oneOf(input.severity, CIMA_INCIDENT_SEVERITIES, 'Severity');
    const materiality = input.materiality === undefined ? undefined : oneOf(input.materiality, CIMA_INCIDENT_MATERIALITIES, 'Materiality');
    const values = {
      id,
      workspaceId,
      entityId,
      title: title(input.title),
      discoveredAt: pastInstant(input.discoveredAt, 'discovery time', entity.timeZone, now),
      severity,
      materiality,
      impact: longText(input.impact, 'impact'),
      ownerPersonId: input.ownerPersonId === undefined ? null : await ownerId(tx, workspaceId, input.ownerPersonId),
      ...(input.checks === undefined ? {} : checkColumns(input.checks, null)),
      createdAt: now,
      updatedAt: now,
    };
    const affected = input.affected === undefined ? [] : await affectedItems(tx, workspaceId, input.affected);
    const [row] = await tx.insert(cimaIncidents).values(values).returning();
    await replaceAffected(tx, workspaceId, row, affected);
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.incidentRecorded, subjectKind: AUDIT_SUBJECT.cimaIncident, subjectId: id, toValue: row.materiality}, actor, now);
    return {id, isAlertRaised: isAlertDue(row, row.materiality)};
  });
}

/**
 * Someone who may record changes what is known (AC1): only the fields sent change, and the audit note names them.
 * A new materiality is its own event (from/to) and never moves the clock (T09). The discovery time is not changed
 * here: it is corrected with a reason (`correctDiscovery`).
 */
export async function updateIncident(
  db: AppDatabase,
  workspaceId: string,
  entityId: string,
  incidentId: string,
  input: Record<string, unknown>,
  actor: Actor,
  caller: EntityCaller,
  now = new Date(),
): Promise<IncidentWrite> {
  return db.transaction(async (tx) => {
    await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    const row = await lockedIncident(tx, workspaceId, entityId, incidentId);
    assertOpen(row);
    if (input.discoveredAt !== undefined) {
      throw new ValidationError('The discovery time is kept as first recorded: append a correction with a reason instead');
    }
    const changes: Partial<IncidentRow> = {};
    if (input.title !== undefined) changes.title = title(input.title);
    if (input.severity !== undefined) changes.severity = oneOf(input.severity, CIMA_INCIDENT_SEVERITIES, 'Severity');
    if (input.materiality !== undefined) changes.materiality = oneOf(input.materiality, CIMA_INCIDENT_MATERIALITIES, 'Materiality');
    // The owner as already recorded is kept as it is, even if they have since left.
    if (input.ownerPersonId !== undefined && input.ownerPersonId !== row.ownerPersonId) changes.ownerPersonId = await ownerId(tx, workspaceId, input.ownerPersonId);
    for (const field of TEXT_FIELDS) {
      if (input[field] !== undefined) changes[field] = longText(input[field], field);
    }
    if (input.checks !== undefined) Object.assign(changes, checkColumns(input.checks, row));
    const changed = (Object.keys(changes) as (keyof IncidentRow)[]).filter((key) => changes[key] !== row[key]);
    if (changes.materiality === CIMA_INCIDENT_MATERIALITY.notMaterial && !row.missedAt && (await clockOf(tx, workspaceId, row, now)) === NOTIFICATION_CLOCK.overdue) {
      // The limit passed with nothing sent while it counted as notifiable: reclassifying it does not erase the miss.
      changes.missedAt = now;
    }
    if (input.affected !== undefined) {
      await replaceAffected(tx, workspaceId, row, await affectedItems(tx, workspaceId, input.affected));
      changed.push('affected' as keyof IncidentRow);
    }
    if (changed.length === 0) {
      return {id: row.id, isAlertRaised: false};
    }
    await tx.update(cimaIncidents).set({...changes, updatedAt: now}).where(eq(cimaIncidents.id, row.id));
    const others = changed.filter((key) => key !== MATERIALITY_COLUMN);
    if (others.length > 0) {
      await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.incidentChanged, subjectKind: AUDIT_SUBJECT.cimaIncident, subjectId: row.id, note: others.join(', ')}, actor, now);
    }
    if (changes.materiality && changes.materiality !== row.materiality) {
      await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.incidentClassified, subjectKind: AUDIT_SUBJECT.cimaIncident, subjectId: row.id, fromValue: row.materiality, toValue: changes.materiality}, actor, now);
    }
    return {id: row.id, isAlertRaised: isAlertDue(row, changes.materiality ?? row.materiality)};
  });
}

/** Appends a line to the chronology (AC1): what happened when, with who recorded it. Never edited. */
export async function addChronology(db: AppDatabase, workspaceId: string, entityId: string, incidentId: string, input: Record<string, unknown>, actor: Actor, caller: EntityCaller, now = new Date()): Promise<IncidentWrite> {
  return db.transaction(async (tx) => {
    const entity = await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    const row = await lockedIncident(tx, workspaceId, entityId, incidentId);
    assertOpen(row);
    await tx.insert(cimaIncidentChronology).values({
      id: newId(),
      workspaceId,
      incidentId: row.id,
      entityId: row.entityId,
      occurredAt: pastInstant(input.occurredAt, 'time', entity.timeZone, now),
      description: atMost(requiredText(input.description, 'description'), CIMA_INCIDENT_TEXT_MAX_LENGTH, 'description'),
      recordedBy: actor.name,
      recordedByUserId: actor.userId ?? null,
      createdAt: now,
    });
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.incidentChronologyAdded, subjectKind: AUDIT_SUBJECT.cimaIncident, subjectId: row.id}, actor, now);
    return {id: row.id, isAlertRaised: false};
  });
}

/**
 * Corrects the discovery time (AC5): the original stays as recorded, and the correction is appended with who made it
 * and why. The clock runs from the earliest of the original and every correction ever made, so a correction can bring
 * the deadline forward but never later. A closed incident takes no correction.
 */
export async function correctDiscovery(db: AppDatabase, workspaceId: string, entityId: string, incidentId: string, input: Record<string, unknown>, actor: Actor, caller: EntityCaller, now = new Date()): Promise<IncidentWrite> {
  return db.transaction(async (tx) => {
    const entity = await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    const row = await lockedIncident(tx, workspaceId, entityId, incidentId);
    assertOpen(row);
    const reason = atMost(requiredText(input.reason, 'reason'), CIMA_INCIDENT_REASON_MAX_LENGTH, 'reason');
    const corrected = pastInstant(input.discoveredAt, 'discovery time', entity.timeZone, now);
    const before = clockStart(row.discoveredAt, row.correctedDiscoveredAt);
    await tx.insert(cimaIncidentCorrections).values({
      id: newId(),
      workspaceId,
      incidentId: row.id,
      entityId: row.entityId,
      field: CIMA_INCIDENT_CORRECTION_FIELD.discoveredAt,
      fromValue: before.toISOString(),
      toValue: corrected.toISOString(),
      reason,
      recordedBy: actor.name,
      recordedByUserId: actor.userId ?? null,
      createdAt: now,
    });
    // Only the earliest correction ever made is kept on the incident: a later one never buys time back.
    const earliest = row.correctedDiscoveredAt && row.correctedDiscoveredAt < corrected ? row.correctedDiscoveredAt : corrected;
    await tx.update(cimaIncidents).set({correctedDiscoveredAt: earliest, updatedAt: now}).where(eq(cimaIncidents.id, row.id));
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.incidentCorrected, subjectKind: AUDIT_SUBJECT.cimaIncident, subjectId: row.id, note: CIMA_INCIDENT_CORRECTION_FIELD.discoveredAt}, actor, now);
    return {id: row.id, isAlertRaised: false};
  });
}

/** The recovery checks still unresolved: neither done, nor not applicable with a note. */
export function unresolvedChecks(row: IncidentRow): IncidentCheck[] {
  return CIMA_INCIDENT_CHECKS.filter((check) => !isCheckResolved(row[CHECK_COLUMNS[check].status] as IncidentCheckStatus, row[CHECK_COLUMNS[check].note] as string | null));
}

/** Someone who may approve closes the incident (T09): refused while a recovery check is unresolved. Closing again changes nothing. */
export async function closeIncident(db: AppDatabase, workspaceId: string, entityId: string, incidentId: string, actor: Actor, caller: EntityCaller, now = new Date()): Promise<IncidentWrite> {
  return db.transaction(async (tx) => {
    await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.approve);
    const row = await lockedIncident(tx, workspaceId, entityId, incidentId);
    if (row.closedAt) {
      return {id: row.id, isAlertRaised: false};
    }
    const open = unresolvedChecks(row);
    if (open.length > 0) {
      throw new ValidationError(`Closing needs each recovery check done, or not applicable with a note. Unresolved: ${open.join(', ')}`);
    }
    await tx.update(cimaIncidents).set({closedAt: now, updatedAt: now}).where(eq(cimaIncidents.id, row.id));
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.incidentClosed, subjectKind: AUDIT_SUBJECT.cimaIncident, subjectId: row.id}, actor, now);
    return {id: row.id, isAlertRaised: false};
  });
}

/** "1 Dec 2026, 10:00 (America/Cayman)": an instant as the entity reads it. */
export function entityTime(instant: Date, timeZone: string): string {
  return `${localDateTimeIn(instant, timeZone).replace('T', ' ')} (${timeZone})`;
}

/**
 * The draft text, from the incident as recorded now. It quotes no person: the owner is left for whoever sends it to
 * add. Unknown values are written as unknown, so the draft never reads as more certain than the record.
 */
function draftBody(kind: NotificationKind, entity: {legalName: string; timeZone: string}, row: IncidentRow, affected: AffectedInput[]): string {
  const missing = 'Not recorded yet';
  const lines = [
    kind === NOTIFICATION_KIND.initial ? 'Notification of a cybersecurity incident' : 'Follow-up update on a cybersecurity incident',
    `Regulated entity: ${entity.legalName}`,
    `Incident: ${row.title}`,
    `Discovered: ${entityTime(clockStart(row.discoveredAt, row.correctedDiscoveredAt), entity.timeZone)}`,
    `Severity (our classification): ${SEVERITY_LABEL[row.severity]}`,
    `Materiality: ${MATERIALITY_LABEL[row.materiality]}`,
    `Affected assets and providers: ${affected.length ? affected.map((item) => item.name).join(', ') : missing}`,
    `Impact: ${row.impact ?? missing}`,
    `Response so far: ${row.response ?? missing}`,
    `Recovery: ${row.recovery ?? missing}`,
    '',
    kind === NOTIFICATION_KIND.initial
      ? `Prepared under the Rule – Cybersecurity for Regulated Entities, ${CIMA_NOTIFICATION_SOURCE.initial.sourceId} ${CIMA_NOTIFICATION_SOURCE.initial.clauseRef}.`
      : `Prepared as an update under the Statement of Guidance – Cybersecurity for Regulated Entities, ${CIMA_NOTIFICATION_SOURCE.followUp.sourceId} ${CIMA_NOTIFICATION_SOURCE.followUp.clauseRef}.`,
    `Draft prepared in ${PRODUCT_NAME}. Review, approve and send it yourself; ${PRODUCT_NAME} sends nothing.`,
  ];
  return lines.join('\n');
}

/** Drafts a notification or follow-up from the incident (AC4): a draft, never sent. */
export async function draftNotification(db: AppDatabase, workspaceId: string, entityId: string, incidentId: string, input: Record<string, unknown>, actor: Actor, caller: EntityCaller, now = new Date()): Promise<IncidentWrite> {
  const kind = input.kind === undefined ? NOTIFICATION_KIND.initial : oneOf(input.kind, NOTIFICATION_KINDS, 'Kind');
  return db.transaction(async (tx) => {
    const entity = await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    const row = await lockedIncident(tx, workspaceId, entityId, incidentId);
    assertOpen(row);
    const affected = await tx.select().from(cimaIncidentAffected).where(eq(cimaIncidentAffected.incidentId, row.id)).orderBy(asc(cimaIncidentAffected.name));
    const id = newId();
    await tx.insert(cimaIncidentNotifications).values({id, workspaceId, incidentId: row.id, entityId: row.entityId, kind, body: draftBody(kind, entity, row, affected), draftedBy: actor.name, draftedByUserId: actor.userId ?? null, createdAt: now, updatedAt: now});
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.notificationDrafted, subjectKind: AUDIT_SUBJECT.incidentNotification, subjectId: id, toValue: kind}, actor, now);
    return {id: row.id, isAlertRaised: false};
  });
}

async function lockedNotification(tx: AppDatabase, workspaceId: string, incidentId: string, notificationId: string) {
  const [row] = isUuid(notificationId)
    ? await tx
        .select()
        .from(cimaIncidentNotifications)
        .where(and(eq(cimaIncidentNotifications.workspaceId, workspaceId), eq(cimaIncidentNotifications.incidentId, incidentId), eq(cimaIncidentNotifications.id, notificationId)))
        .for('no key update')
    : [];
  if (!row) {
    throw new NotFoundError(NOTIFICATION_NOT_FOUND);
  }
  return row;
}

/** A person (never an API key or an agent) who may approve approves a draft (AC4). Approving it again changes nothing. */
export async function approveNotification(
  db: AppDatabase,
  workspaceId: string,
  entityId: string,
  incidentId: string,
  notificationId: string,
  actor: Actor,
  caller: EntityCaller,
  now = new Date(),
): Promise<IncidentWrite> {
  if (!actor.userId) {
    throw new ForbiddenError('Only a person signed in to App Register can approve a notification, not an API key');
  }
  const approverId = actor.userId;
  return db.transaction(async (tx) => {
    await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.approve);
    const incident = await lockedIncident(tx, workspaceId, entityId, incidentId);
    assertOpen(incident);
    const row = await lockedNotification(tx, workspaceId, incident.id, notificationId);
    if (row.status === NOTIFICATION_STATUS.draft) {
      await tx
        .update(cimaIncidentNotifications)
        .set({status: NOTIFICATION_STATUS.approved, approvedBy: actor.name, approvedByUserId: approverId, approvedAt: now, updatedAt: now})
        .where(eq(cimaIncidentNotifications.id, row.id));
      await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.notificationApproved, subjectKind: AUDIT_SUBJECT.incidentNotification, subjectId: row.id}, actor, now);
    }
    return {id: incident.id, isAlertRaised: false};
  });
}

/**
 * A person (never an API key or an agent) records that they sent an approved notification outside App Register (AC4):
 * when and how. A draft cannot be recorded as sent, nor a time before the clock started; a time before the approval in
 * App Register is kept and shown as such. Once recorded it is not changed; when it was recorded is kept too.
 */
export async function recordNotificationSent(
  db: AppDatabase,
  workspaceId: string,
  entityId: string,
  incidentId: string,
  notificationId: string,
  input: Record<string, unknown>,
  actor: Actor,
  caller: EntityCaller,
  now = new Date(),
): Promise<IncidentWrite> {
  if (!actor.userId) {
    throw new ForbiddenError('Only a person signed in to App Register can record a notification as sent, not an API key');
  }
  return db.transaction(async (tx) => {
    const entity = await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    const incident = await lockedIncident(tx, workspaceId, entityId, incidentId);
    assertOpen(incident);
    const row = await lockedNotification(tx, workspaceId, incident.id, notificationId);
    if (row.status === NOTIFICATION_STATUS.draft) {
      throw new ValidationError('A person must approve this notification before it is recorded as sent');
    }
    if (row.status === NOTIFICATION_STATUS.sent) {
      throw new ValidationError('This notification is already recorded as sent');
    }
    const sentAt = pastInstant(input.sentAt, 'sent time', entity.timeZone, now);
    if (sentAt < clockStart(incident.discoveredAt, incident.correctedDiscoveredAt)) {
      throw new ValidationError('The sent time cannot be before the incident was discovered');
    }
    const method = oneOf(input.method, NOTIFICATION_METHODS, 'Method');
    await tx
      .update(cimaIncidentNotifications)
      .set({status: NOTIFICATION_STATUS.sent, sentAt, sentMethod: method, sentRecordedBy: actor.name, sentRecordedByUserId: actor.userId, sentRecordedAt: now, updatedAt: now})
      .where(eq(cimaIncidentNotifications.id, row.id));
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.notificationSent, subjectKind: AUDIT_SUBJECT.incidentNotification, subjectId: row.id, toValue: method}, actor, now);
    return {id: incident.id, isAlertRaised: false};
  });
}

/** The notification's text to download (AC4). Exporting is an audit event and changes nothing else: it never marks it sent. */
export async function exportNotification(db: AppDatabase, workspaceId: string, entityId: string, incidentId: string, notificationId: string, actor: Actor, now = new Date()): Promise<string> {
  await incidentRow(db, workspaceId, entityId, incidentId);
  const row = await lockedNotification(db, workspaceId, incidentId.toLowerCase(), notificationId);
  await recordEvent(db, workspaceId, {action: AUDIT_ACTION.notificationExported, subjectKind: AUDIT_SUBJECT.incidentNotification, subjectId: row.id}, actor, now);
  const status = row.status === NOTIFICATION_STATUS.draft ? 'DRAFT: not approved' : row.status === NOTIFICATION_STATUS.approved ? 'Approved: not recorded as sent' : 'Recorded as sent';
  return `${status}\n\n${row.body}\n`;
}

async function incidentRow(db: AppDatabase, workspaceId: string, entityId: string, incidentId: string): Promise<IncidentRow> {
  const [row] = isUuid(incidentId)
    ? await db.select().from(cimaIncidents).where(and(eq(cimaIncidents.workspaceId, workspaceId), eq(cimaIncidents.entityId, entityId), eq(cimaIncidents.id, incidentId)))
    : [];
  if (!row) {
    throw new NotFoundError(INCIDENT_NOT_FOUND);
  }
  return row;
}

/** When the first notification was recorded as sent, per incident. */
async function initialSentAt(db: AppDatabase, workspaceId: string, incidentIds: string[]): Promise<Map<string, Date>> {
  if (incidentIds.length === 0) {
    return new Map();
  }
  const rows = await db
    .select({incidentId: cimaIncidentNotifications.incidentId, sentAt: cimaIncidentNotifications.sentAt})
    .from(cimaIncidentNotifications)
    .where(
      and(
        eq(cimaIncidentNotifications.workspaceId, workspaceId),
        inArray(cimaIncidentNotifications.incidentId, incidentIds),
        eq(cimaIncidentNotifications.kind, NOTIFICATION_KIND.initial),
        eq(cimaIncidentNotifications.status, NOTIFICATION_STATUS.sent),
      ),
    )
    .orderBy(asc(cimaIncidentNotifications.sentAt));
  const sent = new Map<string, Date>();
  for (const row of rows) {
    if (row.sentAt && !sent.has(row.incidentId)) sent.set(row.incidentId, row.sentAt);
  }
  return sent;
}

async function summaries(db: AppDatabase, workspaceId: string, rows: IncidentRow[], now: Date): Promise<IncidentSummary[]> {
  const ownerIds = rows.map((row) => row.ownerPersonId).filter((id): id is string => id !== null);
  const [owners, sent] = await Promise.all([
    ownerIds.length ? db.select({id: people.id, name: people.name}).from(people).where(and(eq(people.workspaceId, workspaceId), inArray(people.id, ownerIds))) : [],
    initialSentAt(
      db,
      workspaceId,
      rows.map((row) => row.id),
    ),
  ]);
  return rows.map((row) => {
    const deadline = notificationDeadline(row.discoveredAt, row.correctedDiscoveredAt);
    return {
      id: row.id,
      entityId: row.entityId,
      title: row.title,
      discoveredAt: row.discoveredAt,
      correctedDiscoveredAt: row.correctedDiscoveredAt,
      clockStartAt: clockStart(row.discoveredAt, row.correctedDiscoveredAt),
      deadline,
      severity: row.severity,
      materiality: row.materiality,
      needsUrgentReview: needsUrgentReview(row.severity, row.materiality),
      clock: notificationClock({materiality: row.materiality, deadline, initialSentAt: sent.get(row.id) ?? null, missedAt: row.missedAt}, now),
      owner: owners.find((owner) => owner.id === row.ownerPersonId) ?? null,
      alertedAt: row.alertedAt,
      missedAt: row.missedAt,
      closedAt: row.closedAt,
    };
  });
}

/** Where one incident stands on the clock now, inside a write. */
async function clockOf(tx: AppDatabase, workspaceId: string, row: IncidentRow, now: Date): Promise<NotificationClock> {
  const [summary] = await summaries(tx, workspaceId, [row], now);
  return summary.clock;
}

/** Most urgent first: by where each stands on the clock, then the nearest deadline. */
const CLOCK_ORDER: NotificationClock[] = [NOTIFICATION_CLOCK.overdue, NOTIFICATION_CLOCK.notifyNow, NOTIFICATION_CLOCK.reviewUrgently, NOTIFICATION_CLOCK.sentLate, NOTIFICATION_CLOCK.sent, NOTIFICATION_CLOCK.notRequired];

/** The entity's incidents, most urgent first. Callers check access first. */
export async function listIncidents(db: AppDatabase, workspaceId: string, entityId: string, now = new Date()): Promise<IncidentSummary[]> {
  const rows = await db
    .select()
    .from(cimaIncidents)
    .where(and(eq(cimaIncidents.workspaceId, workspaceId), eq(cimaIncidents.entityId, entityId)))
    .orderBy(desc(cimaIncidents.discoveredAt), asc(cimaIncidents.id));
  const list = await summaries(db, workspaceId, rows, now);
  return list.sort((a, b) => CLOCK_ORDER.indexOf(a.clock) - CLOCK_ORDER.indexOf(b.clock) || a.deadline.getTime() - b.deadline.getTime());
}

/** One incident with everything recorded on it. `entityId` is required on reads by the routes; a replay finds it from the incident. */
export async function getIncident(db: AppDatabase, workspaceId: string, incidentId: string, entityId?: string, now = new Date()): Promise<IncidentView> {
  const [row] = isUuid(incidentId)
    ? await db
        .select()
        .from(cimaIncidents)
        .where(and(eq(cimaIncidents.workspaceId, workspaceId), eq(cimaIncidents.id, incidentId), entityId ? eq(cimaIncidents.entityId, entityId) : undefined))
    : [];
  if (!row) {
    throw new NotFoundError(INCIDENT_NOT_FOUND);
  }
  const [[summary], affected, chronology, corrections, notifications, owners] = await Promise.all([
    summaries(db, workspaceId, [row], now),
    db.select().from(cimaIncidentAffected).where(eq(cimaIncidentAffected.incidentId, row.id)).orderBy(asc(cimaIncidentAffected.kind), asc(cimaIncidentAffected.name)),
    db.select().from(cimaIncidentChronology).where(eq(cimaIncidentChronology.incidentId, row.id)).orderBy(asc(cimaIncidentChronology.occurredAt), asc(cimaIncidentChronology.createdAt)),
    db.select().from(cimaIncidentCorrections).where(eq(cimaIncidentCorrections.incidentId, row.id)).orderBy(asc(cimaIncidentCorrections.createdAt)),
    db.select().from(cimaIncidentNotifications).where(eq(cimaIncidentNotifications.incidentId, row.id)).orderBy(asc(cimaIncidentNotifications.createdAt)),
    complianceOwnerEmails(db, row.entityId),
  ]);
  return {
    ...summary,
    impact: row.impact,
    response: row.response,
    recovery: row.recovery,
    findings: row.findings,
    checks: Object.fromEntries(
      CIMA_INCIDENT_CHECKS.map((check) => [check, {status: row[CHECK_COLUMNS[check].status] as IncidentCheckStatus, note: row[CHECK_COLUMNS[check].note] as string | null}]),
    ) as Record<IncidentCheck, CheckView>,
    affected: affected.map(({id, kind, appId, name}) => ({id, kind, appId, name})),
    chronology: chronology.map(({id, occurredAt, description, recordedBy, createdAt}) => ({id, occurredAt, description, recordedBy, createdAt})),
    corrections: corrections.map(({id, field, fromValue, toValue, reason, recordedBy, createdAt}) => ({id, field, fromValue, toValue, reason, recordedBy, createdAt})),
    notifications: notifications.map(({id, kind, status, body, draftedBy, approvedBy, approvedAt, sentAt, sentMethod, sentRecordedBy, sentRecordedAt, createdAt}) => ({
      id,
      kind,
      status,
      body,
      draftedBy,
      approvedBy,
      approvedAt,
      sentAt,
      sentMethod,
      sentRecordedBy,
      sentRecordedAt,
      createdAt,
    })),
    hasNoOneToAlert: isNotifiable(row.materiality) && !row.alertedAt && owners.length === 0,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** The emails of the people holding the compliance owner role on the entity who are still members of its workspace. */
async function complianceOwnerEmails(db: AppDatabase, entityId: string): Promise<string[]> {
  const rows = await db
    .select({email: users.email})
    .from(legalEntityRoles)
    .innerJoin(memberships, and(eq(memberships.workspaceId, legalEntityRoles.workspaceId), eq(memberships.userId, legalEntityRoles.userId)))
    .innerJoin(users, eq(users.id, legalEntityRoles.userId))
    .where(and(eq(legalEntityRoles.entityId, entityId), eq(legalEntityRoles.role, ENTITY_ROLE.complianceOwner), isNull(legalEntityRoles.removedAt)));
  return rows.map((row) => row.email);
}

/**
 * The immediate alert's email (C7: the existing email port, the sink until a provider is set up), sent after the change
 * has committed to the entity's compliance owners. It names the entity and the deadline and links to the incident;
 * it never carries the incident's own text, which may hold personal data. Only once the email has gone is `alertedAt`
 * set and the alert recorded, so a failed send is tried again on the next run (`sendDueIncidentAlerts`). With no
 * compliance owner, nothing is sent and the incident says no one was alerted. Answers how many people were emailed.
 */
export async function sendIncidentAlert(db: AppDatabase, workspaceId: string, incidentId: string, actor: Actor, options: {email: EmailPort; from: string; appUrl?: string}, now = new Date()): Promise<number> {
  const [row] = await db
    .select({incident: cimaIncidents, legalName: legalEntities.legalName, timeZone: legalEntities.timeZone})
    .from(cimaIncidents)
    .innerJoin(legalEntities, eq(legalEntities.id, cimaIncidents.entityId))
    .where(and(eq(cimaIncidents.workspaceId, workspaceId), eq(cimaIncidents.id, incidentId)));
  if (!row || !isAlertDue(row.incident, row.incident.materiality)) {
    return 0;
  }
  const owners = await complianceOwnerEmails(db, row.incident.entityId);
  if (owners.length === 0) {
    return 0;
  }
  const deadline = notificationDeadline(row.incident.discoveredAt, row.incident.correctedDiscoveredAt);
  const link = options.appUrl ? `${options.appUrl}${cimaIncidentRoute(row.incident.entityId, row.incident.id)}` : cimaIncidentRoute(row.incident.entityId, row.incident.id);
  const materiality = MATERIALITY_LABEL[row.incident.materiality].toLowerCase();
  await options.email.send({
    from: options.from,
    to: owners,
    subject: `Notify CIMA now: an incident at ${row.legalName} was classified ${materiality}`,
    text: [
      `An incident at ${row.legalName} was classified ${materiality}.`,
      `CIMA expects written notification immediately. 72 hours from discovery is the outer limit, not a waiting period: ${entityTime(deadline, row.timeZone)}.`,
      `Review the draft, approve it and send it yourself: ${link}`,
    ].join('\n\n'),
  });
  await db.transaction(async (tx) => {
    const [marked] = await tx
      .update(cimaIncidents)
      .set({alertedAt: now})
      .where(and(eq(cimaIncidents.id, row.incident.id), isNull(cimaIncidents.alertedAt)))
      .returning({id: cimaIncidents.id});
    if (marked) {
      await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.incidentAlerted, subjectKind: AUDIT_SUBJECT.cimaIncident, subjectId: row.incident.id, toValue: row.incident.materiality}, actor, now);
    }
  });
  return owners.length;
}

/** Retries every alert still due in the workspace (a send that failed, or one never tried); a failure is left for the next run. */
export async function sendDueIncidentAlerts(db: AppDatabase, workspaceId: string, options: {email: EmailPort; from: string; appUrl?: string}, now = new Date()): Promise<number> {
  const due = await db
    .select({id: cimaIncidents.id})
    .from(cimaIncidents)
    .where(and(eq(cimaIncidents.workspaceId, workspaceId), isNull(cimaIncidents.alertedAt), isNull(cimaIncidents.closedAt), inArray(cimaIncidents.materiality, NOTIFIABLE_MATERIALITIES)));
  let sent = 0;
  for (const {id} of due) {
    sent += await sendIncidentAlert(db, workspaceId, id, SYSTEM_ACTOR, options, now).catch(() => 0);
  }
  return sent;
}
