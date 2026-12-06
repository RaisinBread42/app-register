import {and, asc, desc, eq, inArray} from 'drizzle-orm';
import {
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  ENTITY_ACTION,
  EVIDENCE_TEXT_MAX_LENGTH,
  EVIDENCE_TITLE_MAX_LENGTH,
  FINDING_CLOSURE,
  FINDING_GAP,
  FINDING_SEVERITIES,
  FINDING_STATUS,
  RETEST_RESULT,
  RETEST_RESULTS,
  type AuditAction,
  type EntityAction,
  type FindingClosure,
  type FindingGap,
  type FindingSeverity,
  type FindingStatus,
  type RetestResult,
} from '@/lib/constants';
import {todayIn} from '@/lib/contract-dates';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {auditEvents, evidenceItems, findingControls, findingRetests, findings, legalEntities, memberships, users} from '@/lib/db/schema';
import {isIsoDateOnly} from '@/lib/notice-alerts';
import {actorColumns, type Actor} from './actor';
import {controlRefsOf, memberId} from './cima-evidence';
import {ForbiddenError, NotFoundError, ValidationError} from './errors';
import {assertEntityAccess, type EntityCaller} from './legal-entities';
import {atMost, optionalLine, optionalText} from './validation';

/**
 * [95] Findings of a legal entity (spec F10, T10): what is wrong, how severe, where it came from, the action to take, who
 * owns it and by when, and the controls it is about (each reads as failed while the finding is open). A finding closes
 * only on a passing retest or an approved rationale, approved by a signed-in person who did not record that retest or
 * write that rationale. Closed means closed. Every change is an audit event, as for evidence.
 */

export type RetestView = {id: string; result: RetestResult; testedOn: string; note: string | null; evidenceId: string | null; recordedByUserId: string | null; recordedByName: string; createdAt: Date};

export type FindingView = {
  id: string;
  entityId: string;
  title: string;
  severity: FindingSeverity;
  source: string;
  action: string | null;
  /** Null when nobody is accountable: none was named, or they are no longer a member of the workspace. */
  owner: {id: string; name: string} | null;
  dueOn: string | null;
  status: FindingStatus;
  controlRefs: string[];
  /** The latest first. */
  retests: RetestView[];
  closureRationale: string | null;
  rationaleByUserId: string | null;
  rationaleByName: string | null;
  rationaleAt: Date | null;
  closedAt: Date | null;
  closedByName: string | null;
  closureBasis: FindingClosure | null;
  gaps: FindingGap[];
  createdAt: Date;
  updatedAt: Date;
};

export type FindingInput = {
  title?: unknown;
  severity?: unknown;
  source?: unknown;
  action?: unknown;
  ownerUserId?: unknown;
  dueOn?: unknown;
  controlIds?: unknown;
  closureRationale?: unknown;
};

type FindingRow = typeof findings.$inferSelect;

const FINDING_NOT_FOUND = 'Finding not found';
const IN_WRITE = {isLocked: true};
/** Free-text fields: the history names them, never their text. */
const FREE_TEXT_FIELDS = ['title', 'source', 'action', 'closureRationale'] as const;

/** The signed-in person behind the trail (a retest, a rationale) or a decision (closing a finding): never an API key. */
function person(actor: Actor): {userId: string; name: string} {
  if (!actor.userId) {
    throw new ForbiddenError('Only a person signed in to App Register can do that: a script or an API key cannot');
  }
  return {userId: actor.userId, name: actor.name};
}

async function recordEvent(tx: AppDatabase, workspaceId: string, event: {action: AuditAction; subjectId: string; fromValue?: string | null; toValue?: string | null; note?: string | null}, actor: Actor, now: Date): Promise<void> {
  await tx.insert(auditEvents).values({
    id: newId(),
    workspaceId,
    occurredAt: now,
    ...actorColumns(actor),
    action: event.action,
    subjectKind: AUDIT_SUBJECT.finding,
    subjectId: event.subjectId,
    fromValue: event.fromValue ?? null,
    toValue: event.toValue ?? null,
    note: event.note ?? null,
  });
}

/** The role check a write makes again inside its transaction, and the entity, which must not be archived. */
async function openEntity(tx: AppDatabase, workspaceId: string, entityId: string, caller: EntityCaller, action: EntityAction) {
  await assertEntityAccess(tx, workspaceId, entityId, caller, action, IN_WRITE);
  const [entity] = await tx.select().from(legalEntities).where(and(eq(legalEntities.workspaceId, workspaceId), eq(legalEntities.id, entityId)));
  if (entity.archivedAt) {
    throw new ValidationError('This legal entity is archived: its findings can no longer be changed');
  }
  return entity;
}

/** An open finding, locked for a change: closed means closed. */
async function openFindingRow(tx: AppDatabase, workspaceId: string, entityId: string, findingId: string): Promise<FindingRow> {
  const [row] = isUuid(findingId)
    ? await tx
        .select()
        .from(findings)
        .where(and(eq(findings.workspaceId, workspaceId), eq(findings.entityId, entityId), eq(findings.id, findingId)))
        .for('update')
    : [];
  if (!row) {
    throw new NotFoundError(FINDING_NOT_FOUND);
  }
  if (row.status === FINDING_STATUS.closed) {
    throw new ValidationError('This finding is closed: it can no longer be changed');
  }
  return row;
}

function strictDate(value: unknown, label: string): string {
  if (typeof value !== 'string' || !isIsoDateOnly(value)) {
    throw new ValidationError(`${label} must be a date as YYYY-MM-DD`);
  }
  return value;
}

function longText(value: unknown, label: string): string | null {
  const text = optionalText(value, label);
  return text === null ? null : atMost(text, EVIDENCE_TEXT_MAX_LENGTH, label);
}

function severityOf(value: unknown): FindingSeverity {
  const found = FINDING_SEVERITIES.find((allowed) => allowed === value);
  if (!found) {
    throw new ValidationError(`severity must be one of: ${FINDING_SEVERITIES.join(', ')}`);
  }
  return found;
}

/** The day a finding was opened, in the entity's time zone: nothing about it can be dated earlier. */
const openedOn = (finding: {createdAt: Date}, timeZone: string) => todayIn(timeZone, finding.createdAt);

/** The fields sent, checked; a field left out is undefined and keeps its value. `earliest` is the first day a due date may be. */
async function checkFields(db: AppDatabase, workspaceId: string, entityId: string, input: FindingInput, earliest: string) {
  const title = input.title === undefined ? undefined : optionalLine(input.title, 'title', EVIDENCE_TITLE_MAX_LENGTH);
  const source = input.source === undefined ? undefined : longText(input.source, 'source');
  if (title === null) {
    throw new ValidationError('Title is required');
  }
  if (source === null) {
    throw new ValidationError('Source: say where the finding came from');
  }
  const dueOn = input.dueOn === undefined || input.dueOn === null ? input.dueOn : strictDate(input.dueOn, 'dueOn');
  if (dueOn && dueOn < earliest) {
    throw new ValidationError(`dueOn cannot be before ${earliest}, the day the finding was opened`);
  }
  return {
    title,
    severity: input.severity === undefined ? undefined : severityOf(input.severity),
    source,
    action: input.action === undefined ? undefined : longText(input.action, 'action'),
    ownerUserId: input.ownerUserId === undefined ? undefined : await memberId(db, workspaceId, input.ownerUserId),
    dueOn,
    controlRefs: input.controlIds === undefined ? undefined : await controlRefsOf(db, workspaceId, entityId, input.controlIds),
    closureRationale: input.closureRationale === undefined ? undefined : longText(input.closureRationale, 'closureRationale'),
  };
}

async function replaceControls(tx: AppDatabase, owner: {workspaceId: string; entityId: string; findingId: string}, controlRefs: string[] | undefined, now: Date): Promise<void> {
  if (controlRefs === undefined) {
    return;
  }
  await tx.delete(findingControls).where(eq(findingControls.findingId, owner.findingId));
  if (controlRefs.length > 0) {
    await tx.insert(findingControls).values(controlRefs.map((controlRef) => ({id: newId(), ...owner, controlRef, createdAt: now})));
  }
}

function gapsOf(row: FindingRow, owner: FindingView['owner'], today: string): FindingGap[] {
  const isOpen = row.status === FINDING_STATUS.open;
  const gaps: [boolean, FindingGap][] = [
    [owner === null, FINDING_GAP.owner],
    [row.action === null, FINDING_GAP.action],
    [row.dueOn === null, FINDING_GAP.dueDate],
    [isOpen && row.dueOn !== null && row.dueOn < today, FINDING_GAP.overdue],
  ];
  return isOpen ? gaps.filter(([isMissing]) => isMissing).map(([, gap]) => gap) : [];
}

async function findingViews(db: AppDatabase, workspaceId: string, entityId: string, now: Date, ids?: string[]): Promise<FindingView[]> {
  const [entity] = isUuid(entityId) ? await db.select().from(legalEntities).where(and(eq(legalEntities.workspaceId, workspaceId), eq(legalEntities.id, entityId))) : [];
  if (!entity) {
    throw new NotFoundError('Legal entity not found');
  }
  const today = todayIn(entity.timeZone, now);
  const rows = await db
    .select({finding: findings, ownerName: users.name, ownerIsMember: memberships.userId})
    .from(findings)
    .leftJoin(users, eq(users.id, findings.ownerUserId))
    .leftJoin(memberships, and(eq(memberships.userId, findings.ownerUserId), eq(memberships.workspaceId, workspaceId)))
    .where(and(eq(findings.workspaceId, workspaceId), eq(findings.entityId, entityId), ...(ids ? [inArray(findings.id, ids)] : [])))
    .orderBy(desc(findings.createdAt), asc(findings.id));
  const findingIds = rows.map((row) => row.finding.id);
  const [controls, retests] = findingIds.length
    ? await Promise.all([
        db.select().from(findingControls).where(and(eq(findingControls.workspaceId, workspaceId), inArray(findingControls.findingId, findingIds))),
        db
          .select()
          .from(findingRetests)
          .where(and(eq(findingRetests.workspaceId, workspaceId), inArray(findingRetests.findingId, findingIds)))
          .orderBy(desc(findingRetests.testedOn), desc(findingRetests.createdAt)),
      ])
    : [[], []];
  return rows.map(({finding, ownerName, ownerIsMember}) => {
    const owner = finding.ownerUserId && ownerName && ownerIsMember ? {id: finding.ownerUserId, name: ownerName} : null;
    return {
      id: finding.id,
      entityId: finding.entityId,
      title: finding.title,
      severity: finding.severity,
      source: finding.source,
      action: finding.action,
      owner,
      dueOn: finding.dueOn,
      status: finding.status,
      controlRefs: controls.filter((row) => row.findingId === finding.id).map((row) => row.controlRef).sort(),
      retests: retests
        .filter((row) => row.findingId === finding.id)
        .map(({id, result, testedOn, note, evidenceId, recordedByUserId, recordedByName, createdAt}) => ({id, result, testedOn, note, evidenceId, recordedByUserId, recordedByName, createdAt})),
      closureRationale: finding.closureRationale,
      rationaleByUserId: finding.rationaleByUserId,
      rationaleByName: finding.rationaleByName,
      rationaleAt: finding.rationaleAt,
      closedAt: finding.closedAt,
      closedByName: finding.closedByName,
      closureBasis: finding.closureBasis,
      gaps: gapsOf(finding, owner, today),
      createdAt: finding.createdAt,
      updatedAt: finding.updatedAt,
    };
  });
}

/** The entity's findings, newest first. Callers check read access first. */
export async function listFindings(db: AppDatabase, workspaceId: string, entityId: string, now = new Date()): Promise<FindingView[]> {
  return findingViews(db, workspaceId, entityId, now);
}

export async function getFinding(db: AppDatabase, workspaceId: string, entityId: string, findingId: string, now = new Date()): Promise<FindingView> {
  const [view] = isUuid(findingId) ? await findingViews(db, workspaceId, entityId, now, [findingId]) : [];
  if (!view) {
    throw new NotFoundError(FINDING_NOT_FOUND);
  }
  return view;
}

/** A repeated write answers with the finding as it is now (`replayBody`), found by its id alone. */
export async function getFindingById(db: AppDatabase, workspaceId: string, findingId: string): Promise<FindingView> {
  const [row] = isUuid(findingId) ? await db.select({entityId: findings.entityId}).from(findings).where(and(eq(findings.workspaceId, workspaceId), eq(findings.id, findingId))) : [];
  if (!row) {
    throw new NotFoundError(FINDING_NOT_FOUND);
  }
  return getFinding(db, workspaceId, row.entityId, findingId);
}

/** A contributor (or the compliance owner, or an Admin) opens a finding: title, severity and source are required. */
export async function openFinding(db: AppDatabase, workspaceId: string, entityId: string, input: FindingInput, actor: Actor, caller: EntityCaller, now = new Date()): Promise<FindingView> {
  const id = newId();
  await db.transaction(async (tx) => {
    const entity = await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    if (input.closureRationale !== undefined) {
      throw new ValidationError('A closure rationale is written on an open finding, not when it is opened');
    }
    const fields = await checkFields(tx, workspaceId, entityId, {severity: null, source: null, ...input}, todayIn(entity.timeZone, now));
    if (fields.title === undefined) {
      throw new ValidationError('Title is required');
    }
    await tx.insert(findings).values({
      id,
      workspaceId,
      entityId,
      title: fields.title,
      severity: fields.severity!,
      source: fields.source!,
      action: fields.action ?? null,
      ownerUserId: fields.ownerUserId ?? null,
      dueOn: fields.dueOn ?? null,
      createdAt: now,
      updatedAt: now,
    });
    await replaceControls(tx, {workspaceId, entityId, findingId: id}, fields.controlRefs ?? [], now);
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.findingOpened, subjectId: id, toValue: fields.severity}, actor, now);
  });
  return getFinding(db, workspaceId, entityId, id, now);
}

/** Who wrote the closure rationale, and when; cleared with it. */
function rationaleWriter(writer: {userId: string; name: string} | null, now: Date) {
  return {rationaleByUserId: writer?.userId ?? null, rationaleByName: writer?.name ?? null, rationaleAt: writer ? now : null};
}

function historyValue(value: unknown): string | null {
  if (value === null || value === undefined || (Array.isArray(value) && value.length === 0)) {
    return null;
  }
  return Array.isArray(value) ? value.join(' ') : String(value);
}

/**
 * Changes the fields sent of an open finding (a field left out keeps its value). Writing a closure rationale needs a
 * signed-in person, who is recorded as its writer: someone else approves it by closing the finding. A contributor can only
 * add controls to an open finding: taking one off needs the approve role too (so the compliance owner or an Admin), so
 * nobody clears a failed control by unlinking it. One audit event per changed field with its earlier and new
 * value; free text by field name only.
 */
export async function updateFinding(db: AppDatabase, workspaceId: string, entityId: string, findingId: string, input: FindingInput, actor: Actor, caller: EntityCaller, now = new Date()): Promise<FindingView> {
  const writer = input.closureRationale === undefined ? null : person(actor);
  await db.transaction(async (tx) => {
    const entity = await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    const row = await openFindingRow(tx, workspaceId, entityId, findingId);
    const fields = await checkFields(tx, workspaceId, entityId, input, openedOn(row, entity.timeZone));
    const controls = await tx.select({ref: findingControls.controlRef}).from(findingControls).where(eq(findingControls.findingId, findingId));
    const before = {
      title: row.title,
      severity: row.severity,
      source: row.source,
      action: row.action,
      ownerUserId: row.ownerUserId,
      dueOn: row.dueOn,
      controlRefs: controls.map((control) => control.ref).sort(),
      closureRationale: row.closureRationale,
    };
    const keys = Object.keys(before) as (keyof typeof before)[];
    const changed = keys.filter((key) => fields[key] !== undefined && historyValue(fields[key]) !== historyValue(before[key]));
    if (changed.length === 0) {
      return;
    }
    if (before.controlRefs.some((ref) => fields.controlRefs !== undefined && !fields.controlRefs.includes(ref))) {
      await assertEntityAccess(tx, workspaceId, entityId, caller, ENTITY_ACTION.approve, IN_WRITE);
    }
    const {title, severity, source, action, ownerUserId, dueOn, closureRationale} = fields;
    const rationaleBy = writer && changed.includes('closureRationale') ? rationaleWriter(closureRationale ? writer : null, now) : {};
    await tx.update(findings).set({title, severity, source, action, ownerUserId, dueOn, closureRationale, ...rationaleBy, updatedAt: now}).where(eq(findings.id, findingId));
    await replaceControls(tx, {workspaceId, entityId, findingId}, fields.controlRefs, now);
    const freeText = changed.filter((key) => (FREE_TEXT_FIELDS as readonly string[]).includes(key));
    for (const key of changed.filter((name) => !freeText.includes(name))) {
      await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.findingChanged, subjectId: findingId, note: key, fromValue: historyValue(before[key]), toValue: historyValue(fields[key])}, actor, now);
    }
    if (freeText.length > 0) {
      await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.findingChanged, subjectId: findingId, note: freeText.join(', ')}, actor, now);
    }
  });
  return getFinding(db, workspaceId, entityId, findingId, now);
}

/**
 * T10: a person signed in records a retest of an open finding (never an API key: a passing retest is what lets someone
 * else close it): pass or fail, the day it was done (not in the future, not before the finding was opened), a note and,
 * optionally, evidence of it from this entity's vault. [103] `foundOn`, the day an imported failing result was performed,
 * lets a retest be dated from then: an outside tool's history can come in after the fact.
 */
export async function recordRetest(
  db: AppDatabase,
  workspaceId: string,
  entityId: string,
  findingId: string,
  input: {result?: unknown; testedOn?: unknown; note?: unknown; evidenceId?: unknown},
  actor: Actor,
  caller: EntityCaller,
  now = new Date(),
  foundOn?: string,
): Promise<FindingView> {
  const tester = person(actor);
  const result = RETEST_RESULTS.find((allowed) => allowed === input.result);
  if (!result) {
    throw new ValidationError(`result must be one of: ${RETEST_RESULTS.join(', ')}`);
  }
  const testedOn = strictDate(input.testedOn, 'testedOn');
  const note = longText(input.note, 'note');
  await db.transaction(async (tx) => {
    const entity = await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    const row = await openFindingRow(tx, workspaceId, entityId, findingId);
    const opened = openedOn(row, entity.timeZone);
    const earliest = foundOn && foundOn < opened ? foundOn : opened;
    if (testedOn > todayIn(entity.timeZone, now) || testedOn < earliest) {
      throw new ValidationError(`testedOn must be between ${earliest}, the day ${earliest === opened ? 'the finding was opened' : 'the failure was found'}, and today`);
    }
    const evidenceId = input.evidenceId === undefined || input.evidenceId === null ? null : await evidenceOf(tx, workspaceId, entityId, input.evidenceId);
    await tx.insert(findingRetests).values({
      id: newId(),
      workspaceId,
      entityId,
      findingId,
      result,
      testedOn,
      note,
      evidenceId,
      recordedByUserId: tester.userId,
      recordedByName: tester.name,
      createdAt: now,
    });
    await tx.update(findings).set({updatedAt: now}).where(eq(findings.id, findingId));
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.findingRetested, subjectId: findingId, toValue: result, note: testedOn}, actor, now);
  });
  return getFinding(db, workspaceId, entityId, findingId, now);
}

/** Evidence of this entity, by id; anything else is a 400. */
async function evidenceOf(tx: AppDatabase, workspaceId: string, entityId: string, value: unknown): Promise<string> {
  const [row] =
    typeof value === 'string' && isUuid(value)
      ? await tx
          .select({id: evidenceItems.id})
          .from(evidenceItems)
          .where(and(eq(evidenceItems.workspaceId, workspaceId), eq(evidenceItems.entityId, entityId), eq(evidenceItems.id, value)))
      : [];
  if (!row) {
    throw new ValidationError('evidenceId must be evidence of this legal entity');
  }
  return row.id;
}

/**
 * T10: the compliance owner or an independent reviewer (or an Admin), signed in, closes an open finding. It closes on
 * its latest retest when that passed, or on its rationale; never on a retest the closer recorded or a rationale the
 * closer wrote. With neither, closing fails. Closing it again is a 400.
 */
export async function closeFinding(db: AppDatabase, workspaceId: string, entityId: string, findingId: string, actor: Actor, caller: EntityCaller, now = new Date()): Promise<FindingView> {
  const closer = person(actor);
  await db.transaction(async (tx) => {
    await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.approve);
    const row = await openFindingRow(tx, workspaceId, entityId, findingId);
    const [latest] = await tx.select().from(findingRetests).where(eq(findingRetests.findingId, findingId)).orderBy(desc(findingRetests.testedOn), desc(findingRetests.createdAt)).limit(1);
    const hasPassed = latest?.result === RETEST_RESULT.pass;
    const basis = closureBasis(hasPassed && latest.recordedByUserId !== closer.userId, row.closureRationale !== null && row.rationaleByUserId !== closer.userId);
    if (!basis) {
      if (hasPassed || row.closureRationale !== null) {
        throw new ForbiddenError('You recorded the passing retest or wrote the rationale: someone else must close this finding');
      }
      throw new ValidationError('Record a passing retest, or write a rationale for closing it, before the finding can be closed');
    }
    await tx.update(findings).set({status: FINDING_STATUS.closed, closureBasis: basis, closedAt: now, closedByUserId: closer.userId, closedByName: closer.name, updatedAt: now}).where(eq(findings.id, findingId));
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.findingClosed, subjectId: findingId, fromValue: FINDING_STATUS.open, toValue: FINDING_STATUS.closed, note: basis}, actor, now);
  });
  return getFinding(db, workspaceId, entityId, findingId, now);
}

/** A passing retest someone else recorded comes first; then a rationale someone else wrote; else none. */
function closureBasis(canCloseOnRetest: boolean, canCloseOnRationale: boolean): FindingClosure | null {
  if (canCloseOnRetest) {
    return FINDING_CLOSURE.retest;
  }
  return canCloseOnRationale ? FINDING_CLOSURE.rationale : null;
}
