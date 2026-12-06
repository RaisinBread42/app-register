import {and, eq, inArray} from 'drizzle-orm';
import {
  ARRANGEMENT_STATUS,
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  DUE_DILIGENCE_AREA_FIELD,
  DUE_DILIGENCE_AREAS,
  DUE_DILIGENCE_NOTE,
  DUE_DILIGENCE_RESULTS,
  DUE_DILIGENCE_RESULTS_WITH_NOTE,
  DUE_DILIGENCE_REVIEW_FIELDS,
  DUE_DILIGENCE_STATUS,
  ENTITY_ACTION,
  EXCEPTION_MAX_MONTHS,
  EXCEPTION_STATUS,
  PROVIDER_TEXT_MAX_LENGTH,
  dueDiligenceAreaNote,
  type AuditAction,
  type DueDiligenceArea,
  type DueDiligenceResult,
  type ExceptionStatus,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {auditEvents, cimaArrangements, cimaDueDiligenceChecks, cimaDueDiligenceExceptions, cimaExceptionGaps} from '@/lib/db/schema';
import {actorColumns, type Actor} from './actor';
import {dueDiligenceGaps, exceptionStatus, getArrangement, recordedAreaCount, type ArrangementView} from './cima-providers';
import {addMonthsIso, reviewMonthsFor, riskPolicyOf} from './cima-risks';
import {ForbiddenError, NotFoundError, ValidationError} from './errors';
import {assertMayRecord, entityToday, type EntityCaller} from './legal-entities';
import {atMost, optionalDate, optionalText} from './validation';

/**
 * [99] Due diligence on an outsourcing arrangement (spec F05; R2 §13.3). Each of its nine areas is recorded with what was
 * found; an area not recorded is unknown. The arrangement's own due diligence status, date and next review ([97]) are
 * written here only, so there is one source of truth: recording an area puts it in progress (a reviewed one too, as the
 * facts changed); marking it reviewed needs every area recorded (T05), a person signed in who may approve, and sets the
 * next review from the entity's reassessment policy (AC4). An exception to the review needs a reason, an expiry and a
 * person other than the one who asked to approve it; it covers only the gaps open when approved, never erases them, and
 * once expired, or once the review is marked done, it covers nothing. Dates are the entity's days, in its time zone.
 */

const EXCEPTION_NOT_FOUND = 'Exception not found';
const CLOSED = 'This arrangement is terminated: its due diligence can no longer be changed';
const NO_GAP_TO_COVER = 'This due diligence has no gap for an exception to cover: it is reviewed and not yet due, or the arrangement is not material';
/** The exceptions that still count: one at a time, and the review ends them. */
const OPEN_EXCEPTION_STATUSES: readonly ExceptionStatus[] = [EXCEPTION_STATUS.pending, EXCEPTION_STATUS.inForce];

async function recordEvent(
  tx: AppDatabase,
  workspaceId: string,
  event: {action: AuditAction; arrangementId: string; note: string | null; fromValue?: string | null; toValue?: string | null},
  actor: Actor,
  now: Date,
): Promise<void> {
  await tx.insert(auditEvents).values({
    id: newId(),
    workspaceId,
    occurredAt: now,
    ...actorColumns(actor),
    action: event.action,
    subjectKind: AUDIT_SUBJECT.cimaArrangement,
    subjectId: event.arrangementId,
    fromValue: event.fromValue ?? null,
    toValue: event.toValue ?? null,
    note: event.note,
  });
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new ValidationError(`${label} must be one of: ${allowed.join(', ')}`);
  }
  return value as T;
}

/** A person signed in themselves, never an API key. AI agents never reach CIMA (`entityCaller`). */
function signedIn(actor: Actor, what: string): string {
  if (!actor.userId) {
    throw new ForbiddenError(`Only a person signed in to App Register can ${what}, not an API key`);
  }
  return actor.userId;
}

/** The arrangement as stored, locked for the change; a terminated one is closed (400). */
async function openArrangement(tx: AppDatabase, arrangementId: string) {
  const [row] = await tx.select().from(cimaArrangements).where(eq(cimaArrangements.id, arrangementId)).for('no key update');
  if (row.status === ARRANGEMENT_STATUS.terminated) {
    throw new ValidationError(CLOSED);
  }
  return row;
}

/** Recording anything puts the due diligence in progress: a reviewed one needs reviewing again, as its facts changed. */
async function markInProgress(tx: AppDatabase, workspaceId: string, arrangement: {id: string; dueDiligenceStatus: string | null}, actor: Actor, now: Date): Promise<void> {
  if (arrangement.dueDiligenceStatus === DUE_DILIGENCE_STATUS.inProgress) {
    return;
  }
  await tx.update(cimaArrangements).set({dueDiligenceStatus: DUE_DILIGENCE_STATUS.inProgress, updatedAt: now}).where(eq(cimaArrangements.id, arrangement.id));
  await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.dueDiligenceRecorded, arrangementId: arrangement.id, note: 'dueDiligenceStatus', fromValue: arrangement.dueDiligenceStatus, toValue: DUE_DILIGENCE_STATUS.inProgress}, actor, now);
}

/**
 * AC3: a contributor, the compliance owner or a tenant admin records what due diligence found for one area: satisfactory,
 * a concern or not applicable (the last two with a note saying why), checked on a day no later than today. Recording the
 * same again changes nothing; any change is in the history (from/to, the note by name only).
 */
export async function recordDueDiligenceCheck(
  db: AppDatabase,
  workspaceId: string,
  entityId: string,
  arrangementId: string,
  input: {area?: unknown; result?: unknown; notes?: unknown; checkedOn?: unknown},
  actor: Actor,
  caller: EntityCaller,
  now = new Date(),
): Promise<ArrangementView> {
  const area = oneOf<DueDiligenceArea>(input.area, DUE_DILIGENCE_AREAS, 'Area');
  const result = oneOf<DueDiligenceResult>(input.result, DUE_DILIGENCE_RESULTS, 'Result');
  const notesText = optionalText(input.notes, 'notes');
  const notes = notesText === null ? null : atMost(notesText, PROVIDER_TEXT_MAX_LENGTH, 'notes');
  if (DUE_DILIGENCE_RESULTS_WITH_NOTE.includes(result) && notes === null) {
    throw new ValidationError('A concern or a not-applicable area needs a note saying why');
  }
  const arrangement = await getArrangement(db, workspaceId, arrangementId, entityId);
  const today = await entityToday(db, workspaceId, entityId, now);
  const checkedOn = optionalDate(input.checkedOn, 'checked date') ?? today;
  if (checkedOn > today) {
    throw new ValidationError('The checked date cannot be in the future');
  }
  await db.transaction(async (tx) => {
    await assertMayRecord(tx, workspaceId, entityId, caller);
    const row = await openArrangement(tx, arrangement.id);
    const [before] = await tx
      .select()
      .from(cimaDueDiligenceChecks)
      .where(and(eq(cimaDueDiligenceChecks.arrangementId, row.id), eq(cimaDueDiligenceChecks.area, area)))
      .for('no key update');
    if (before && before.result === result && before.notes === notes && before.checkedOn === checkedOn) {
      return;
    }
    await tx
      .insert(cimaDueDiligenceChecks)
      .values({id: newId(), workspaceId, entityId, arrangementId: row.id, area, result, notes, checkedOn, createdAt: now, updatedAt: now})
      .onConflictDoUpdate({target: [cimaDueDiligenceChecks.arrangementId, cimaDueDiligenceChecks.area], set: {result, notes, checkedOn, updatedAt: now}});
    const event = {action: AUDIT_ACTION.dueDiligenceRecorded, arrangementId: row.id};
    if (before?.result !== result) {
      await recordEvent(tx, workspaceId, {...event, note: dueDiligenceAreaNote(area, DUE_DILIGENCE_AREA_FIELD.result), fromValue: before?.result ?? null, toValue: result}, actor, now);
    }
    if (before?.checkedOn !== checkedOn) {
      await recordEvent(tx, workspaceId, {...event, note: dueDiligenceAreaNote(area, DUE_DILIGENCE_AREA_FIELD.checkedOn), fromValue: before?.checkedOn ?? null, toValue: checkedOn}, actor, now);
    }
    if ((before?.notes ?? null) !== notes) {
      await recordEvent(tx, workspaceId, {...event, note: dueDiligenceAreaNote(area, DUE_DILIGENCE_AREA_FIELD.notes)}, actor, now);
    }
    await markInProgress(tx, workspaceId, row, actor, now);
  });
  return getArrangement(db, workspaceId, arrangement.id, entityId);
}

/**
 * T05: a compliance owner, an independent reviewer or a tenant admin, signed in themselves, marks the due diligence
 * reviewed. Refused (400) while any area is not recorded, and when it is reviewed already. Sets the review date to today
 * and the next review from the entity's policy: shorter for a high-risk provider when the policy says so (AC4). The
 * review done, any exception pending or in force ends: it stood in for this review, never for a later one.
 */
export async function reviewDueDiligence(db: AppDatabase, workspaceId: string, entityId: string, arrangementId: string, actor: Actor, caller: EntityCaller, now = new Date()): Promise<ArrangementView> {
  signedIn(actor, 'mark due diligence reviewed');
  const arrangement = await getArrangement(db, workspaceId, arrangementId, entityId);
  await db.transaction(async (tx) => {
    await assertMayRecord(tx, workspaceId, entityId, caller, ENTITY_ACTION.approve);
    const row = await openArrangement(tx, arrangement.id);
    if (row.dueDiligenceStatus === DUE_DILIGENCE_STATUS.complete) {
      throw new ValidationError('This due diligence is reviewed already: record what changed to review it again');
    }
    const recorded = (await tx.select({area: cimaDueDiligenceChecks.area}).from(cimaDueDiligenceChecks).where(eq(cimaDueDiligenceChecks.arrangementId, row.id))).map((check) => check.area);
    const missing = DUE_DILIGENCE_AREAS.filter((area) => !recorded.includes(area));
    if (missing.length > 0) {
      throw new ValidationError(`Due diligence cannot be marked reviewed before every area is recorded. Not recorded: ${missing.join(', ')}`);
    }
    const today = await entityToday(tx, workspaceId, entityId, now);
    const policy = await riskPolicyOf(tx, workspaceId, entityId);
    const after = {dueDiligenceStatus: DUE_DILIGENCE_STATUS.complete, dueDiligenceOn: today, nextReviewOn: addMonthsIso(today, reviewMonthsFor(policy, row.criticality))};
    await tx.update(cimaArrangements).set({...after, updatedAt: now}).where(eq(cimaArrangements.id, row.id));
    for (const field of DUE_DILIGENCE_REVIEW_FIELDS) {
      if (row[field] !== after[field]) {
        await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.dueDiligenceReviewed, arrangementId: row.id, note: field, fromValue: row[field], toValue: after[field]}, actor, now);
      }
    }
    await endExceptions(tx, workspaceId, row.id, today, actor, now);
  });
  return getArrangement(db, workspaceId, arrangement.id, entityId);
}

/** [99] The exceptions pending or in force end with the review they stood in for; each change is in the history. */
async function endExceptions(tx: AppDatabase, workspaceId: string, arrangementId: string, today: string, actor: Actor, now: Date): Promise<void> {
  const exceptions = await tx.select().from(cimaDueDiligenceExceptions).where(eq(cimaDueDiligenceExceptions.arrangementId, arrangementId));
  const open = exceptions.filter((exception) => OPEN_EXCEPTION_STATUSES.includes(exceptionStatus(exception, today)));
  if (open.length === 0) {
    return;
  }
  await tx.update(cimaDueDiligenceExceptions).set({endedAt: now}).where(inArray(cimaDueDiligenceExceptions.id, open.map((exception) => exception.id)));
  for (const exception of open) {
    const event = {action: AUDIT_ACTION.dueDiligenceReviewed, arrangementId, note: DUE_DILIGENCE_NOTE.exceptionStatus, fromValue: exceptionStatus(exception, today), toValue: EXCEPTION_STATUS.ended};
    await recordEvent(tx, workspaceId, event, actor, now);
  }
}

/** The arrangement's due diligence gaps now: the ones an exception may cover. */
async function gapsToCover(tx: AppDatabase, row: typeof cimaArrangements.$inferSelect, today: string) {
  return dueDiligenceGaps(row, await recordedAreaCount(tx, row.id), today);
}

/**
 * AC3: a person signed in themselves asks for an exception to the review: why, and until when (after today, at most
 * EXCEPTION_MAX_MONTHS ahead, the entity's days). Refused when the due diligence has no gap to cover, and while another
 * exception is pending or in force. It covers nothing until another person approves it.
 */
export async function requestDueDiligenceException(
  db: AppDatabase,
  workspaceId: string,
  entityId: string,
  arrangementId: string,
  input: {reason?: unknown; expiresOn?: unknown},
  actor: Actor,
  caller: EntityCaller,
  now = new Date(),
): Promise<ArrangementView> {
  const requesterId = signedIn(actor, 'ask for an exception');
  const reasonText = optionalText(input.reason, 'reason');
  if (reasonText === null) {
    throw new ValidationError('An exception needs a reason');
  }
  const reason = atMost(reasonText, PROVIDER_TEXT_MAX_LENGTH, 'reason');
  const expiresOn = optionalDate(input.expiresOn, 'expiry date');
  if (expiresOn === null) {
    throw new ValidationError('An exception needs an expiry date');
  }
  const arrangement = await getArrangement(db, workspaceId, arrangementId, entityId);
  const today = await entityToday(db, workspaceId, entityId, now);
  if (expiresOn <= today || expiresOn > addMonthsIso(today, EXCEPTION_MAX_MONTHS)) {
    throw new ValidationError(`The expiry date must be after today and at most ${EXCEPTION_MAX_MONTHS} months ahead`);
  }
  await db.transaction(async (tx) => {
    await assertMayRecord(tx, workspaceId, entityId, caller);
    const row = await openArrangement(tx, arrangement.id);
    if ((await gapsToCover(tx, row, today)).length === 0) {
      throw new ValidationError(NO_GAP_TO_COVER);
    }
    const exceptions = await tx.select().from(cimaDueDiligenceExceptions).where(eq(cimaDueDiligenceExceptions.arrangementId, row.id));
    if (exceptions.some((exception) => OPEN_EXCEPTION_STATUSES.includes(exceptionStatus(exception, today)))) {
      throw new ValidationError('An exception for this arrangement is already pending or in force');
    }
    const id = newId();
    await tx.insert(cimaDueDiligenceExceptions).values({id, workspaceId, entityId, arrangementId: row.id, reason, expiresOn, requestedByUserId: requesterId, requestedByName: actor.name, requestedAt: now, createdAt: now});
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.dueDiligenceExceptionRequested, arrangementId: row.id, note: DUE_DILIGENCE_NOTE.expiresOn, fromValue: null, toValue: expiresOn}, actor, now);
  });
  return getArrangement(db, workspaceId, arrangement.id, entityId);
}

/**
 * AC3: a compliance owner, an independent reviewer or a tenant admin, signed in themselves and not the person who asked,
 * approves an exception (403 for the requester). It covers the due diligence gaps open now, kept with it: a gap opened
 * later is not covered. Refused (400) once approved, expired or ended, with no gap to cover, or on a terminated arrangement.
 */
export async function approveDueDiligenceException(
  db: AppDatabase,
  workspaceId: string,
  entityId: string,
  arrangementId: string,
  exceptionId: string,
  actor: Actor,
  caller: EntityCaller,
  now = new Date(),
): Promise<ArrangementView> {
  const approverId = signedIn(actor, 'approve an exception');
  const arrangement = await getArrangement(db, workspaceId, arrangementId, entityId);
  await db.transaction(async (tx) => {
    await assertMayRecord(tx, workspaceId, entityId, caller, ENTITY_ACTION.approve);
    const row = await openArrangement(tx, arrangement.id);
    const [exception] = isUuid(exceptionId)
      ? await tx
          .select()
          .from(cimaDueDiligenceExceptions)
          .where(and(eq(cimaDueDiligenceExceptions.arrangementId, row.id), eq(cimaDueDiligenceExceptions.id, exceptionId)))
          .for('no key update')
      : [];
    if (!exception) {
      throw new NotFoundError(EXCEPTION_NOT_FOUND);
    }
    if (exception.requestedByUserId === approverId) {
      throw new ForbiddenError('You asked for this exception: someone else must approve it');
    }
    if (exception.approvedAt) {
      throw new ValidationError('This exception is approved already');
    }
    const today = await entityToday(tx, workspaceId, entityId, now);
    const status = exceptionStatus(exception, today);
    if (status === EXCEPTION_STATUS.ended) {
      throw new ValidationError('This exception ended when the due diligence was marked reviewed: ask for a new one if a gap opens again');
    }
    if (status === EXCEPTION_STATUS.expired) {
      throw new ValidationError('This exception has expired: ask for a new one');
    }
    const gaps = await gapsToCover(tx, row, today);
    if (gaps.length === 0) {
      throw new ValidationError(NO_GAP_TO_COVER);
    }
    await tx.update(cimaDueDiligenceExceptions).set({approvedByUserId: approverId, approvedByName: actor.name, approvedAt: now}).where(eq(cimaDueDiligenceExceptions.id, exception.id));
    await tx.insert(cimaExceptionGaps).values(gaps.map((gap) => ({id: newId(), workspaceId, entityId, exceptionId: exception.id, gap})));
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.dueDiligenceExceptionApproved, arrangementId: row.id, note: DUE_DILIGENCE_NOTE.exceptionStatus, fromValue: EXCEPTION_STATUS.pending, toValue: EXCEPTION_STATUS.inForce}, actor, now);
  });
  return getArrangement(db, workspaceId, arrangement.id, entityId);
}
