import {and, asc, desc, eq, inArray, isNull, ne} from 'drizzle-orm';
import {
  APPLICABILITY,
  ASSESSMENT_DOCUMENT_PURPOSE,
  ASSESSMENT_DOCUMENT_PURPOSES,
  ASSESSMENT_CYCLE_STATE,
  ASSESSMENT_DOCUMENTS_MAX,
  ASSESSMENT_GAP,
  ASSESSMENT_PART,
  ASSESSMENT_PERSONNEL_MAX,
  ASSESSMENT_STATUS,
  ASSESSMENT_TEXT_MAX_LENGTH,
  ATTESTATION_RESULT,
  ATTESTATION_RESULTS,
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  BOARD_ACTION_GAP,
  BOARD_ACTION_STATUS,
  BOARD_TITLE_MAX_LENGTH,
  CONTROL_STATUS,
  ENTITY_ACTION,
  EVIDENCE_STATE,
  PACK_STATUS,
  UPCOMING_DAYS,
  type AssessmentCycleState,
  type AssessmentDocumentPurpose,
  type AssessmentGap,
  type AssessmentPart,
  type AssessmentStatus,
  type AttestationResult,
  type AuditAction,
  type AuditSubject,
  type BoardActionGap,
  type BoardActionStatus,
  type ControlStatus,
  type EntityAction,
  type EvidenceState,
} from '@/lib/constants';
import {todayIn} from '@/lib/contract-dates';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {
  auditEvents,
  cimaAssessmentAttestations,
  cimaAssessmentDocuments,
  cimaAssessmentParticipants,
  cimaAssessmentPersonnel,
  cimaAssessmentSchedules,
  cimaAssessments,
  cimaBoardActions,
  cimaBoardDecisions,
  controlPacks,
  evidenceItems,
  legalEntities,
  memberships,
  users,
} from '@/lib/db/schema';
import {addDaysIso, isIsoDateOnly} from '@/lib/notice-alerts';
import {actorColumns, type Actor} from './actor';
import {assessmentCycle, boardPacksDue} from './cima-assessment-cycle';
import {memberId} from './cima-evidence';
import {listEntityControls, type ControlView} from './control-packs';
import {ForbiddenError, NotFoundError, ValidationError, isUniqueViolation} from './errors';
import {assertEntityAccess, type EntityCaller} from './legal-entities';
import {atMost, optionalLine, optionalText} from './validation';

/**
 * [101] A legal entity's annual cybersecurity self-assessment and its board (spec F06, T06, AC1–AC4). The compliance owner
 * sets and approves the schedule; each year's assessment starts against the active pack version, holds its risk appetite,
 * policy documents, assurance and the people responsible, and attests each applicable control. Satisfied needs current
 * evidence a person reviewed: a file alone never satisfies a control. It is approved by a signed-in person who never
 * started, changed, attested or submitted it (kept for good in its participants) and, where independence is required,
 * is not named among its responsible personnel. Board decisions are recorded with their follow-up actions, each open
 * until someone other than its owner or whoever completed it verifies it. Every change is an audit event.
 */

export type ScheduleView = {firstDueOn: string; requiresIndependence: boolean; hasMonthlyBoardPack: boolean; approvedByName: string; approvedAt: Date};

export type AttestationView = {
  controlRef: string;
  result: AttestationResult;
  note: string | null;
  /** The control's evidence when it was attested. */
  evidenceState: EvidenceState;
  isEvidenceReviewed: boolean;
  /** Its clause changed in a newer pack version: it must be attested again, and counts as not attested until then. */
  needsReattest: boolean;
  attestedByUserId: string | null;
  attestedByName: string;
  attestedAt: Date;
};

/** An applicable or undecided control of the pack version an open assessment covers, with its attestation if any. */
export type AssessedControl = {
  id: string;
  controlRef: string;
  sourceId: string;
  clauseRef: string;
  clauseHeading: string;
  status: ControlStatus;
  isApplicable: boolean;
  evidence: EvidenceState;
  /** A person reviewed its current evidence: what satisfied needs, with no open finding. */
  isReviewed: boolean;
  openFindings: number;
  attestation: AttestationView | null;
};

export type AssessmentView = {
  id: string;
  dueOn: string;
  status: AssessmentStatus;
  packId: string;
  packVersion: number;
  requiresIndependence: boolean;
  riskAppetite: string | null;
  startedByUserId: string | null;
  startedByName: string;
  submittedByUserId: string | null;
  submittedByName: string | null;
  submittedAt: Date | null;
  returnNote: string | null;
  approvedByName: string | null;
  approvedAt: Date | null;
  documents: {evidenceId: string; title: string; purpose: AssessmentDocumentPurpose}[];
  /** Null `user`: they are no longer a member of the workspace, a gap. */
  personnel: {user: {id: string; name: string} | null; responsibility: string}[];
  attestations: AttestationView[];
  /** While it is not approved: the controls it covers. Empty once approved; its attestations stay. */
  controls: AssessedControl[];
  /** Who worked on it (started, changed, attested or submitted it), kept for good. */
  participantUserIds: string[];
  /** Who may not approve it: everyone who worked on it, and where independence is required everyone named in its personnel now. */
  ineligibleApproverUserIds: string[];
  gaps: AssessmentGap[];
  createdAt: Date;
  updatedAt: Date;
};

export type BoardActionView = {
  id: string;
  decisionId: string;
  title: string;
  /** Null when nobody is accountable: none was named, or they are no longer a member of the workspace. */
  owner: {id: string; name: string} | null;
  dueOn: string | null;
  status: BoardActionStatus;
  /** Open until verified: a completed action still counts as open (T06). */
  isOpen: boolean;
  completionNote: string | null;
  completedByUserId: string | null;
  completedByName: string | null;
  completedAt: Date | null;
  verifiedByName: string | null;
  verifiedAt: Date | null;
  gaps: BoardActionGap[];
};

export type BoardDecisionView = {id: string; assessmentId: string | null; decidedOn: string; title: string; details: string | null; recordedByName: string; createdAt: Date; actions: BoardActionView[]};

export type AssessmentRegister = {
  entityId: string;
  /** Today in the entity's time zone: what overdue and coming up are measured against. */
  today: string;
  schedule: ScheduleView | null;
  cycle: {state: AssessmentCycleState; dueOn: string | null};
  /**
   * AC4: when the monthly board pack (a product default) is due: the oldest month still owed, else the next; null when it
   * is switched off and no month is owed (switching it off never hides an owed month). The calendar's rule ([102]
   * `boardPacksDue`): before `today` means overdue.
   */
  monthlyBoardPackDueOn: string | null;
  /** [102] How many months' packs are overdue: owed with no board decision in their month, and their month end passed. */
  monthlyBoardPacksOverdue: number;
  /** Newest first. */
  assessments: AssessmentView[];
  latestApproved: {id: string; dueOn: string; approvedAt: Date; approvedByName: string} | null;
  /** Newest first. */
  decisions: BoardDecisionView[];
};

export type ScheduleInput = {firstDueOn?: unknown; requiresIndependence?: unknown; hasMonthlyBoardPack?: unknown};
export type AssessmentInput = {riskAppetite?: unknown; documents?: unknown; personnel?: unknown};

type AssessmentRow = typeof cimaAssessments.$inferSelect;
type ActionRow = typeof cimaBoardActions.$inferSelect;

const ENTITY_NOT_FOUND = 'Legal entity not found';
const ASSESSMENT_NOT_FOUND = 'Assessment not found';
const DECISION_NOT_FOUND = 'Board decision not found';
const ACTION_NOT_FOUND = 'Board action not found';
const IN_WRITE = {isLocked: true};

/** The signed-in person behind an attestation, a sign-off or a verification: an API key or an AI agent is refused. */
function person(actor: Actor): {userId: string; name: string} {
  if (!actor.userId) {
    throw new ForbiddenError('Only a person signed in to App Register can do that: a script or an API key cannot');
  }
  return {userId: actor.userId, name: actor.name};
}

/** T06: who may not approve an assessment: everyone who worked on it, and where independence is required everyone named in its personnel as it stands. */
function ineligibleApprovers(participantIds: string[], namedIds: string[], requiresIndependence: boolean): string[] {
  return [...new Set([...participantIds, ...(requiresIndependence ? namedIds : [])])];
}

/** Keeps for good that these people worked on the assessment this way. Never cleared: a return or a new attestation leaves it. */
async function addParticipants(tx: AppDatabase, row: Pick<AssessmentRow, 'id' | 'workspaceId' | 'entityId'>, userIds: string[], part: AssessmentPart, now: Date): Promise<void> {
  if (userIds.length === 0) {
    return;
  }
  await tx
    .insert(cimaAssessmentParticipants)
    .values(userIds.map((userId) => ({id: newId(), workspaceId: row.workspaceId, entityId: row.entityId, assessmentId: row.id, userId, part, createdAt: now})))
    .onConflictDoNothing();
}

async function recordEvent(
  tx: AppDatabase,
  workspaceId: string,
  event: {action: AuditAction; subjectKind: AuditSubject; subjectId: string; fromValue?: string | null; toValue?: string | null; note?: string | null},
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
async function openEntity(tx: AppDatabase, workspaceId: string, entityId: string, caller: EntityCaller, action: EntityAction) {
  await assertEntityAccess(tx, workspaceId, entityId, caller, action, IN_WRITE);
  const [entity] = await tx.select().from(legalEntities).where(and(eq(legalEntities.workspaceId, workspaceId), eq(legalEntities.id, entityId)));
  if (entity.archivedAt) {
    throw new ValidationError('This legal entity is archived: its assessments and board records can no longer be changed');
  }
  return entity;
}

/** Two starts that cross: the database keeps one open assessment per entity, and the one that loses is refused, not a 500. */
function withOneOpen<T>(write: () => Promise<T>): Promise<T> {
  return write().catch((error: unknown) => {
    throw isUniqueViolation(error) ? new ValidationError('An assessment is already open for this entity: approve it before the next one starts') : error;
  });
}

/** The first day a cycle due on `dueOn` can be started: when it becomes due soon. */
const startsFrom = (dueOn: string) => addDaysIso(dueOn, -UPCOMING_DAYS);

function strictDate(value: unknown, label: string): string {
  if (typeof value !== 'string' || !isIsoDateOnly(value)) {
    throw new ValidationError(`${label} must be a date as YYYY-MM-DD`);
  }
  return value;
}

function flag(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') {
    throw new ValidationError(`${label} must be true or false`);
  }
  return value;
}

function longText(value: unknown, label: string): string | null {
  const text = optionalText(value, label);
  return text === null ? null : atMost(text, ASSESSMENT_TEXT_MAX_LENGTH, label);
}

function requiredLine(value: unknown, label: string): string {
  const line = optionalLine(value, label, BOARD_TITLE_MAX_LENGTH);
  if (line === null) {
    throw new ValidationError(`${label[0].toUpperCase()}${label.slice(1)} is required`);
  }
  return line;
}

const isCurrentAndReviewed = (control: ControlView) => control.linkedEvidence.some((evidence) => evidence.state === EVIDENCE_STATE.current && evidence.isReviewed);

/** The controls an open assessment covers: those of its pack version that apply or are still undecided. */
function assessedControls(controls: ControlView[], packId: string, attestations: AttestationView[]): AssessedControl[] {
  const byRef = new Map(attestations.map((attestation) => [attestation.controlRef, attestation]));
  return controls
    .filter((control) => control.packId === packId && control.status !== CONTROL_STATUS.notApplicable)
    .map((control) => ({
      id: control.id,
      controlRef: control.controlRef,
      sourceId: control.sourceId,
      clauseRef: control.clauseRef,
      clauseHeading: control.clauseHeading,
      status: control.status,
      isApplicable: control.applicability === APPLICABILITY.applicable,
      evidence: control.evidence,
      isReviewed: isCurrentAndReviewed(control),
      openFindings: control.openFindings.length,
      attestation: byRef.get(control.controlRef) ?? null,
    }));
}

function assessmentGaps(view: Pick<AssessmentView, 'status' | 'documents' | 'personnel' | 'riskAppetite' | 'controls'>): AssessmentGap[] {
  const has = (purpose: AssessmentDocumentPurpose) => view.documents.some((document) => document.purpose === purpose);
  const {policy, riskAppetite, independentAssurance} = ASSESSMENT_DOCUMENT_PURPOSE;
  const isOpen = view.status !== ASSESSMENT_STATUS.approved;
  const gaps: [boolean, AssessmentGap][] = [
    [isOpen && view.controls.some((control) => !control.isApplicable), ASSESSMENT_GAP.pendingApplicability],
    [isOpen && view.controls.some((control) => control.isApplicable && (!control.attestation || control.attestation.needsReattest)), ASSESSMENT_GAP.unattested],
    [!has(policy), ASSESSMENT_GAP.policyDocument],
    [view.riskAppetite === null && !has(riskAppetite), ASSESSMENT_GAP.riskAppetite],
    [view.personnel.length === 0 || view.personnel.some((entry) => entry.user === null), ASSESSMENT_GAP.personnel],
    [!has(independentAssurance), ASSESSMENT_GAP.independentAssurance],
  ];
  return gaps.filter(([isMissing]) => isMissing).map(([, gap]) => gap);
}

function actionView(row: ActionRow, owner: BoardActionView['owner'], today: string): BoardActionView {
  const isOpen = row.status !== BOARD_ACTION_STATUS.verified;
  const gaps: [boolean, BoardActionGap][] = [
    [owner === null, BOARD_ACTION_GAP.owner],
    [row.dueOn === null, BOARD_ACTION_GAP.dueDate],
    [row.dueOn !== null && row.dueOn < today, BOARD_ACTION_GAP.overdue],
  ];
  return {
    id: row.id,
    decisionId: row.decisionId,
    title: row.title,
    owner,
    dueOn: row.dueOn,
    status: row.status,
    isOpen,
    completionNote: row.completionNote,
    completedByUserId: row.completedByUserId,
    completedByName: row.completedByName,
    completedAt: row.completedAt,
    verifiedByName: row.verifiedByName,
    verifiedAt: row.verifiedAt,
    gaps: isOpen ? gaps.filter(([isMissing]) => isMissing).map(([, gap]) => gap) : [],
  };
}

/** AC1, AC3, AC4: the entity's schedule, cycle, assessments and board, as the Assessment & board tab and the Overview show them. Callers check read access first. */
export async function getAssessmentRegister(db: AppDatabase, workspaceId: string, entityId: string, now = new Date()): Promise<AssessmentRegister> {
  const [entity] = isUuid(entityId) ? await db.select().from(legalEntities).where(and(eq(legalEntities.workspaceId, workspaceId), eq(legalEntities.id, entityId))) : [];
  if (!entity) {
    throw new NotFoundError(ENTITY_NOT_FOUND);
  }
  const today = todayIn(entity.timeZone, now);
  const [cycle, rows, decisions, actions] = await Promise.all([
    assessmentCycle(db, workspaceId, entityId, today),
    db
      .select({assessment: cimaAssessments, packVersion: controlPacks.version})
      .from(cimaAssessments)
      .innerJoin(controlPacks, eq(controlPacks.id, cimaAssessments.packId))
      .where(and(eq(cimaAssessments.workspaceId, workspaceId), eq(cimaAssessments.entityId, entityId)))
      .orderBy(desc(cimaAssessments.dueOn)),
    db
      .select()
      .from(cimaBoardDecisions)
      .where(and(eq(cimaBoardDecisions.workspaceId, workspaceId), eq(cimaBoardDecisions.entityId, entityId)))
      .orderBy(desc(cimaBoardDecisions.decidedOn), desc(cimaBoardDecisions.createdAt)),
    db
      .select({action: cimaBoardActions, ownerName: users.name, ownerIsMember: memberships.userId})
      .from(cimaBoardActions)
      .leftJoin(users, eq(users.id, cimaBoardActions.ownerUserId))
      .leftJoin(memberships, and(eq(memberships.userId, cimaBoardActions.ownerUserId), eq(memberships.workspaceId, workspaceId)))
      .where(and(eq(cimaBoardActions.workspaceId, workspaceId), eq(cimaBoardActions.entityId, entityId)))
      .orderBy(asc(cimaBoardActions.createdAt)),
  ]);
  const ids = rows.map((row) => row.assessment.id);
  const isAnyOpen = rows.some((row) => row.assessment.status !== ASSESSMENT_STATUS.approved);
  const [attestations, documents, personnel, participants, controls] = await Promise.all([
    ids.length ? db.select().from(cimaAssessmentAttestations).where(and(eq(cimaAssessmentAttestations.workspaceId, workspaceId), inArray(cimaAssessmentAttestations.assessmentId, ids))).orderBy(asc(cimaAssessmentAttestations.controlRef)) : [],
    ids.length
      ? db
          .select({document: cimaAssessmentDocuments, title: evidenceItems.title})
          .from(cimaAssessmentDocuments)
          .innerJoin(evidenceItems, eq(evidenceItems.id, cimaAssessmentDocuments.evidenceId))
          .where(and(eq(cimaAssessmentDocuments.workspaceId, workspaceId), inArray(cimaAssessmentDocuments.assessmentId, ids)))
          .orderBy(asc(evidenceItems.title))
      : [],
    ids.length
      ? db
          .select({entry: cimaAssessmentPersonnel, name: users.name, isMember: memberships.userId})
          .from(cimaAssessmentPersonnel)
          .leftJoin(users, eq(users.id, cimaAssessmentPersonnel.userId))
          .leftJoin(memberships, and(eq(memberships.userId, cimaAssessmentPersonnel.userId), eq(memberships.workspaceId, workspaceId)))
          .where(and(eq(cimaAssessmentPersonnel.workspaceId, workspaceId), inArray(cimaAssessmentPersonnel.assessmentId, ids)))
          .orderBy(asc(cimaAssessmentPersonnel.createdAt))
      : [],
    ids.length ? db.select().from(cimaAssessmentParticipants).where(and(eq(cimaAssessmentParticipants.workspaceId, workspaceId), inArray(cimaAssessmentParticipants.assessmentId, ids))) : [],
    isAnyOpen ? listEntityControls(db, workspaceId, entityId, undefined, now).then((view) => view.controls) : [],
  ]);
  const assessments = rows.map(({assessment, packVersion}) => {
    const own = attestations
      .filter((row) => row.assessmentId === assessment.id)
      .map(({controlRef, result, note, evidenceState, isEvidenceReviewed, needsReattest, attestedByUserId, attestedByName, attestedAt}) => ({
        controlRef,
        result,
        note,
        evidenceState,
        isEvidenceReviewed,
        needsReattest,
        attestedByUserId,
        attestedByName,
        attestedAt,
      }));
    const participantIds = [...new Set(participants.filter((row) => row.assessmentId === assessment.id).map((row) => row.userId))];
    const ownPersonnel = personnel.filter((row) => row.entry.assessmentId === assessment.id);
    const view = {
      id: assessment.id,
      dueOn: assessment.dueOn,
      status: assessment.status,
      packId: assessment.packId,
      packVersion,
      requiresIndependence: assessment.requiresIndependence,
      riskAppetite: assessment.riskAppetite,
      startedByUserId: assessment.startedByUserId,
      startedByName: assessment.startedByName,
      submittedByUserId: assessment.submittedByUserId,
      submittedByName: assessment.submittedByName,
      submittedAt: assessment.submittedAt,
      returnNote: assessment.returnNote,
      approvedByName: assessment.approvedByName,
      approvedAt: assessment.approvedAt,
      documents: documents.filter((row) => row.document.assessmentId === assessment.id).map((row) => ({evidenceId: row.document.evidenceId, title: row.title, purpose: row.document.purpose})),
      personnel: ownPersonnel.map((row) => ({user: row.entry.userId && row.name && row.isMember ? {id: row.entry.userId, name: row.name} : null, responsibility: row.entry.responsibility})),
      attestations: own,
      controls: assessment.status === ASSESSMENT_STATUS.approved ? [] : assessedControls(controls, assessment.packId, own),
      participantUserIds: participantIds,
      ineligibleApproverUserIds: ineligibleApprovers(
        participantIds,
        ownPersonnel.flatMap((row) => row.entry.userId ?? []),
        assessment.requiresIndependence,
      ),
      createdAt: assessment.createdAt,
      updatedAt: assessment.updatedAt,
    };
    return {...view, gaps: assessmentGaps(view)};
  });
  const latest = rows.find((row) => row.assessment.status === ASSESSMENT_STATUS.approved)?.assessment;
  const schedule = cycle.schedule;
  const boardPacks = await boardPacksDue(db, workspaceId, entityId, schedule, entity.timeZone, today);
  return {
    entityId,
    today,
    schedule: schedule && {firstDueOn: schedule.firstDueOn, requiresIndependence: schedule.requiresIndependence, hasMonthlyBoardPack: schedule.hasMonthlyBoardPack, approvedByName: schedule.approvedByName, approvedAt: schedule.approvedAt},
    cycle: {state: cycle.state, dueOn: cycle.dueOn},
    // The product default is on until someone switches it off; its dates follow the calendar's rule ([102]).
    monthlyBoardPackDueOn: boardPacks[0] ?? null,
    monthlyBoardPacksOverdue: boardPacks.filter((dueOn) => dueOn < today).length,
    assessments,
    latestApproved: latest && latest.approvedAt && latest.approvedByName ? {id: latest.id, dueOn: latest.dueOn, approvedAt: latest.approvedAt, approvedByName: latest.approvedByName} : null,
    decisions: decisions.map((decision) => ({
      id: decision.id,
      assessmentId: decision.assessmentId,
      decidedOn: decision.decidedOn,
      title: decision.title,
      details: decision.details,
      recordedByName: decision.recordedByName,
      createdAt: decision.createdAt,
      actions: actions
        .filter((row) => row.action.decisionId === decision.id)
        .map((row) => actionView(row.action, row.action.ownerUserId && row.ownerName && row.ownerIsMember ? {id: row.action.ownerUserId, name: row.ownerName} : null, today)),
    })),
  };
}

/**
 * T06, AC4: the compliance owner (or a tenant admin), signed in, sets and approves the assessment schedule: the first due
 * date (each later assessment is due on its anniversary), whether approval needs independence, and whether the monthly
 * board pack is on. Only the fields sent change; one audit event per changed field, with its earlier and new value.
 * A change applies from the next cycle: an open assessment keeps its due date, and so does a cycle already due soon or
 * overdue, until it is approved. Independence is fixed when an assessment starts: turning it on also applies to the open one,
 * turning it off never does. Switching the monthly board pack off never touches the annual assessment.
 */
export async function setAssessmentSchedule(db: AppDatabase, workspaceId: string, entityId: string, input: ScheduleInput, actor: Actor, caller: EntityCaller, now = new Date()): Promise<AssessmentRegister> {
  const approver = person(actor);
  const sent = {
    firstDueOn: input.firstDueOn === undefined ? undefined : strictDate(input.firstDueOn, 'firstDueOn'),
    requiresIndependence: input.requiresIndependence === undefined ? undefined : flag(input.requiresIndependence, 'requiresIndependence'),
    hasMonthlyBoardPack: input.hasMonthlyBoardPack === undefined ? undefined : flag(input.hasMonthlyBoardPack, 'hasMonthlyBoardPack'),
  };
  await db.transaction(async (tx) => {
    const entity = await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.manage);
    const [current] = await tx.select().from(cimaAssessmentSchedules).where(eq(cimaAssessmentSchedules.entityId, entityId)).for('update');
    const cycle = await assessmentCycle(tx, workspaceId, entityId, todayIn(entity.timeZone, now));
    const firstDueOn = sent.firstDueOn ?? current?.firstDueOn;
    if (!firstDueOn) {
      throw new ValidationError('firstDueOn: say when the first annual assessment is due');
    }
    const next = {firstDueOn, requiresIndependence: sent.requiresIndependence ?? current?.requiresIndependence ?? true, hasMonthlyBoardPack: sent.hasMonthlyBoardPack ?? current?.hasMonthlyBoardPack ?? true};
    const keys = Object.keys(next) as (keyof typeof next)[];
    const changed = keys.filter((key) => !current || next[key] !== current[key]);
    if (changed.length === 0) {
      return;
    }
    const approval = {approvedByUserId: approver.userId, approvedByName: approver.name, approvedAt: now, updatedAt: now};
    if (current) {
      // A cycle due soon or overdue stays due when it was, so it is never put off: the new first date applies from the cycle after it.
      const isCycleDue = cycle.state === ASSESSMENT_CYCLE_STATE.dueSoon || cycle.state === ASSESSMENT_CYCLE_STATE.overdue;
      const heldDueOn = changed.includes('firstDueOn') && isCycleDue ? cycle.dueOn : current.heldDueOn;
      await tx.update(cimaAssessmentSchedules).set({...next, heldDueOn, ...approval}).where(eq(cimaAssessmentSchedules.id, current.id));
    } else {
      await tx.insert(cimaAssessmentSchedules).values({id: newId(), workspaceId, entityId, ...next, ...approval, createdAt: now});
    }
    if (next.requiresIndependence) {
      await tx
        .update(cimaAssessments)
        .set({requiresIndependence: true})
        .where(and(eq(cimaAssessments.workspaceId, workspaceId), eq(cimaAssessments.entityId, entityId), ne(cimaAssessments.status, ASSESSMENT_STATUS.approved)));
    }
    for (const key of changed) {
      await recordEvent(
        tx,
        workspaceId,
        {action: AUDIT_ACTION.assessmentScheduleSet, subjectKind: AUDIT_SUBJECT.legalEntity, subjectId: entityId, note: key, fromValue: current ? String(current[key]) : null, toValue: String(next[key])},
        actor,
        now,
      );
    }
  });
  return getAssessmentRegister(db, workspaceId, entityId, now);
}

/**
 * AC1, T06: the compliance owner or a contributor, signed in, starts the assessment due next on the approved schedule,
 * against the entity's active pack version. Refused without an approved schedule or an active pack, before the cycle is
 * due soon (an annual assessment is not made a year ahead), and while another cycle is still open (also when two starts
 * cross: the database keeps one open assessment per entity, and the second is refused the same way).
 */
export async function startAssessment(db: AppDatabase, workspaceId: string, entityId: string, actor: Actor, caller: EntityCaller, now = new Date()): Promise<AssessmentRegister> {
  const starter = person(actor);
  await withOneOpen(() =>
    db.transaction(async (tx) => {
      const entity = await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
      const cycle = await assessmentCycle(tx, workspaceId, entityId, todayIn(entity.timeZone, now));
      if (!cycle.schedule || !cycle.dueOn) {
        throw new ValidationError('Set and approve the assessment schedule first');
      }
      const [open] = await tx
        .select({dueOn: cimaAssessments.dueOn})
        .from(cimaAssessments)
        .where(and(eq(cimaAssessments.workspaceId, workspaceId), eq(cimaAssessments.entityId, entityId), ne(cimaAssessments.status, ASSESSMENT_STATUS.approved)));
      if (open) {
        throw new ValidationError(`The assessment due on ${open.dueOn} has already been started: approve it before the next one starts`);
      }
      if (cycle.state === ASSESSMENT_CYCLE_STATE.scheduled) {
        throw new ValidationError(`The assessment due on ${cycle.dueOn} can be started from ${startsFrom(cycle.dueOn)}, ${UPCOMING_DAYS} days before it is due`);
      }
      const [pack] = await tx
        .select({id: controlPacks.id})
        .from(controlPacks)
        .where(and(eq(controlPacks.entityId, entityId), eq(controlPacks.status, PACK_STATUS.active), eq(controlPacks.isPreview, false)));
      if (!pack) {
        throw new ValidationError('Publish a reviewed control pack on the Controls tab first: an assessment is made against it');
      }
      const [started] = await tx.select({id: cimaAssessments.id}).from(cimaAssessments).where(and(eq(cimaAssessments.entityId, entityId), eq(cimaAssessments.dueOn, cycle.dueOn)));
      if (started) {
        throw new ValidationError(`The assessment due on ${cycle.dueOn} has already been started`);
      }
      const id = newId();
      await tx.insert(cimaAssessments).values({
        id,
        workspaceId,
        entityId,
        packId: pack.id,
        dueOn: cycle.dueOn,
        requiresIndependence: cycle.schedule.requiresIndependence,
        startedByUserId: starter.userId,
        startedByName: starter.name,
        createdAt: now,
        updatedAt: now,
      });
      await addParticipants(tx, {id, workspaceId, entityId}, [starter.userId], ASSESSMENT_PART.started, now);
      await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.assessmentStarted, subjectKind: AUDIT_SUBJECT.cimaAssessment, subjectId: id, toValue: cycle.dueOn}, actor, now);
    }),
  );
  return getAssessmentRegister(db, workspaceId, entityId, now);
}

/** An assessment of this entity, locked for a change; approved means closed, and only a draft changes unless `allowed` says otherwise. */
async function assessmentRow(tx: AppDatabase, workspaceId: string, entityId: string, assessmentId: string, allowed: AssessmentStatus[] = [ASSESSMENT_STATUS.draft]): Promise<AssessmentRow> {
  const [row] = isUuid(assessmentId)
    ? await tx
        .select()
        .from(cimaAssessments)
        .where(and(eq(cimaAssessments.workspaceId, workspaceId), eq(cimaAssessments.entityId, entityId), eq(cimaAssessments.id, assessmentId)))
        .for('update')
    : [];
  if (!row) {
    throw new NotFoundError(ASSESSMENT_NOT_FOUND);
  }
  if (row.status === ASSESSMENT_STATUS.approved) {
    throw new ValidationError('This assessment is approved: it can no longer be changed');
  }
  if (!allowed.includes(row.status)) {
    throw new ValidationError(row.status === ASSESSMENT_STATUS.submitted ? 'This assessment is submitted for approval: a reviewer must return it to draft first' : 'Submit this assessment for approval first');
  }
  return row;
}

type DocumentLink = {evidenceId: string; purpose: AssessmentDocumentPurpose};

/** The documents sent: evidence of this entity that is not archived, each with what it is for. */
async function documentsOf(tx: AppDatabase, workspaceId: string, entityId: string, value: unknown): Promise<DocumentLink[]> {
  if (!Array.isArray(value) || value.length > ASSESSMENT_DOCUMENTS_MAX) {
    throw new ValidationError(`documents must be a list of at most ${ASSESSMENT_DOCUMENTS_MAX} { evidenceId, purpose }`);
  }
  const links = value.map((entry: {evidenceId?: unknown; purpose?: unknown}) => {
    const purpose = ASSESSMENT_DOCUMENT_PURPOSES.find((allowed) => allowed === entry?.purpose);
    if (!purpose || typeof entry.evidenceId !== 'string' || !isUuid(entry.evidenceId)) {
      throw new ValidationError(`Each document needs an evidenceId and a purpose: one of ${ASSESSMENT_DOCUMENT_PURPOSES.join(', ')}`);
    }
    return {evidenceId: entry.evidenceId.toLowerCase(), purpose};
  });
  const unique = [...new Map(links.map((link) => [`${link.purpose} ${link.evidenceId}`, link])).values()];
  const ids = [...new Set(unique.map((link) => link.evidenceId))];
  const found = ids.length
    ? await tx
        .select({id: evidenceItems.id})
        .from(evidenceItems)
        .where(and(eq(evidenceItems.workspaceId, workspaceId), eq(evidenceItems.entityId, entityId), inArray(evidenceItems.id, ids), isNull(evidenceItems.archivedAt)))
    : [];
  if (found.length !== ids.length) {
    throw new ValidationError('documents must be evidence of this legal entity that is not archived');
  }
  return unique.sort((a, b) => `${a.purpose} ${a.evidenceId}`.localeCompare(`${b.purpose} ${b.evidenceId}`));
}

type PersonnelEntry = {userId: string; responsibility: string};

/** The people sent: members of this workspace, each once, with what they are responsible for. */
async function personnelOf(tx: AppDatabase, workspaceId: string, value: unknown): Promise<PersonnelEntry[]> {
  if (!Array.isArray(value) || value.length > ASSESSMENT_PERSONNEL_MAX) {
    throw new ValidationError(`personnel must be a list of at most ${ASSESSMENT_PERSONNEL_MAX} { userId, responsibility }`);
  }
  const entries = value.map((entry: {userId?: unknown; responsibility?: unknown}) => ({
    userId: typeof entry?.userId === 'string' && isUuid(entry.userId) ? entry.userId.toLowerCase() : '',
    responsibility: requiredLine(entry?.responsibility, 'responsibility'),
  }));
  const ids = entries.map((entry) => entry.userId);
  const found = ids.every(Boolean) ? await tx.select({userId: memberships.userId}).from(memberships).where(and(eq(memberships.workspaceId, workspaceId), inArray(memberships.userId, ids))) : [];
  if (new Set(ids).size !== ids.length || found.length !== ids.length) {
    throw new ValidationError('personnel must name each member of this workspace once');
  }
  return entries;
}

const historyOf = (values: string[]) => (values.length ? [...values].sort().join(' ') : null);

/**
 * AC1: the compliance owner or a contributor, signed in, changes a draft's risk appetite, its documents (evidence from
 * the vault, each a policy document, the risk appetite, independent assurance or an external assessment) and the people
 * responsible. Only the fields sent change. One audit event per changed field: documents and people by id, from and to;
 * free text (the risk appetite, a responsibility) by field name only. Whoever changes something has worked on it; a
 * change that changes nothing records nothing.
 */
export async function updateAssessment(db: AppDatabase, workspaceId: string, entityId: string, assessmentId: string, input: AssessmentInput, actor: Actor, caller: EntityCaller, now = new Date()): Promise<AssessmentRegister> {
  const author = person(actor);
  const riskAppetite = input.riskAppetite === undefined ? undefined : longText(input.riskAppetite, 'riskAppetite');
  await db.transaction(async (tx) => {
    await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    const row = await assessmentRow(tx, workspaceId, entityId, assessmentId);
    const owner = {workspaceId, entityId, assessmentId};
    let isChanged = false;
    if (riskAppetite !== undefined && riskAppetite !== row.riskAppetite) {
      isChanged = true;
      await tx.update(cimaAssessments).set({riskAppetite}).where(eq(cimaAssessments.id, assessmentId));
      await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.assessmentChanged, subjectKind: AUDIT_SUBJECT.cimaAssessment, subjectId: assessmentId, note: 'riskAppetite'}, actor, now);
    }
    if (input.documents !== undefined) {
      const documents = await documentsOf(tx, workspaceId, entityId, input.documents);
      const before = await tx.select().from(cimaAssessmentDocuments).where(eq(cimaAssessmentDocuments.assessmentId, assessmentId));
      const [from, to] = [historyOf(before.map((link) => `${link.purpose}:${link.evidenceId}`)), historyOf(documents.map((link) => `${link.purpose}:${link.evidenceId}`))];
      if (from !== to) {
        isChanged = true;
        await tx.delete(cimaAssessmentDocuments).where(eq(cimaAssessmentDocuments.assessmentId, assessmentId));
        if (documents.length > 0) {
          await tx.insert(cimaAssessmentDocuments).values(documents.map((link) => ({id: newId(), ...owner, ...link, createdAt: now})));
        }
        await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.assessmentChanged, subjectKind: AUDIT_SUBJECT.cimaAssessment, subjectId: assessmentId, note: 'documents', fromValue: from, toValue: to}, actor, now);
      }
    }
    if (input.personnel !== undefined) {
      const personnel = await personnelOf(tx, workspaceId, input.personnel);
      const before = await tx.select().from(cimaAssessmentPersonnel).where(eq(cimaAssessmentPersonnel.assessmentId, assessmentId));
      const isSame = before.length === personnel.length && personnel.every((entry) => before.some((was) => was.userId === entry.userId && was.responsibility === entry.responsibility));
      if (!isSame) {
        isChanged = true;
        await tx.delete(cimaAssessmentPersonnel).where(eq(cimaAssessmentPersonnel.assessmentId, assessmentId));
        if (personnel.length > 0) {
          await tx.insert(cimaAssessmentPersonnel).values(personnel.map((entry) => ({id: newId(), ...owner, ...entry, createdAt: now})));
        }
        const [from, to] = [historyOf(before.map((was) => was.userId ?? '')), historyOf(personnel.map((entry) => entry.userId))];
        await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.assessmentChanged, subjectKind: AUDIT_SUBJECT.cimaAssessment, subjectId: assessmentId, note: 'personnel', fromValue: from, toValue: to}, actor, now);
      }
    }
    if (isChanged) {
      await addParticipants(tx, row, [author.userId], ASSESSMENT_PART.changed, now);
      await tx.update(cimaAssessments).set({updatedAt: now}).where(eq(cimaAssessments.id, assessmentId));
    }
  });
  return getAssessmentRegister(db, workspaceId, entityId, now);
}

/**
 * AC1, T06: the compliance owner or a contributor, signed in, attests one applicable control of a draft: satisfied,
 * partly or not, with a note (required unless satisfied). Satisfied needs current evidence a person reviewed and no open
 * finding about the control: an uploaded file alone never satisfies it. The evidence's state is kept with the attestation.
 * Attesting again replaces the result, clears a "changed in the new pack version" flag, and adds the attester to its
 * participants; whoever attested it before stays one.
 */
export async function attestControl(
  db: AppDatabase,
  workspaceId: string,
  entityId: string,
  assessmentId: string,
  input: {controlId?: unknown; result?: unknown; note?: unknown},
  actor: Actor,
  caller: EntityCaller,
  now = new Date(),
): Promise<AssessmentRegister> {
  const attester = person(actor);
  const result = ATTESTATION_RESULTS.find((allowed) => allowed === input.result);
  if (!result) {
    throw new ValidationError(`result must be one of: ${ATTESTATION_RESULTS.join(', ')}`);
  }
  const note = longText(input.note, 'note');
  if (result !== ATTESTATION_RESULT.satisfied && !note) {
    throw new ValidationError('Note: say what is missing or not working');
  }
  await db.transaction(async (tx) => {
    await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    const row = await assessmentRow(tx, workspaceId, entityId, assessmentId);
    const controls = (await listEntityControls(tx, workspaceId, entityId, undefined, now)).controls;
    const control = controls.find((candidate) => candidate.id === input.controlId && candidate.packId === row.packId);
    if (!control) {
      throw new ValidationError('controlId must be a control of the pack version this assessment covers');
    }
    if (control.applicability !== APPLICABILITY.applicable) {
      throw new ValidationError('Only a control that applies can be attested: decide on the Controls tab whether it applies first');
    }
    const isReviewed = isCurrentAndReviewed(control);
    if (result === ATTESTATION_RESULT.satisfied && (!isReviewed || control.openFindings.length > 0)) {
      throw new ValidationError('Satisfied needs current evidence a person has reviewed, and no open finding: an uploaded file alone does not satisfy a control');
    }
    const [current] = await tx
      .select()
      .from(cimaAssessmentAttestations)
      .where(and(eq(cimaAssessmentAttestations.assessmentId, assessmentId), eq(cimaAssessmentAttestations.controlRef, control.controlRef)))
      .for('update');
    await addParticipants(tx, row, [attester.userId], ASSESSMENT_PART.attested, now);
    if (current && !current.needsReattest && current.result === result && current.note === note && current.attestedByUserId === attester.userId) {
      return;
    }
    const values = {result, note, evidenceState: control.evidence, isEvidenceReviewed: isReviewed, needsReattest: false, attestedByUserId: attester.userId, attestedByName: attester.name, attestedAt: now};
    if (current) {
      await tx.update(cimaAssessmentAttestations).set(values).where(eq(cimaAssessmentAttestations.id, current.id));
    } else {
      await tx.insert(cimaAssessmentAttestations).values({id: newId(), workspaceId, entityId, assessmentId, controlRef: control.controlRef, ...values, createdAt: now});
    }
    await tx.update(cimaAssessments).set({updatedAt: now}).where(eq(cimaAssessments.id, assessmentId));
    await recordEvent(
      tx,
      workspaceId,
      {action: AUDIT_ACTION.controlAttested, subjectKind: AUDIT_SUBJECT.cimaAssessment, subjectId: assessmentId, note: control.controlRef, fromValue: current?.result ?? null, toValue: result},
      actor,
      now,
    );
  });
  return getAssessmentRegister(db, workspaceId, entityId, now);
}

/**
 * Refuses an assessment that still has controls whose applicability is unknown, applicable controls not attested (or
 * changed in a new pack version since), or a control attested satisfied whose evidence is no longer current and reviewed
 * or that now has an open finding: those are named, to attest again.
 */
async function assertComplete(tx: AppDatabase, workspaceId: string, entityId: string, row: AssessmentRow, now: Date): Promise<void> {
  const controls = (await listEntityControls(tx, workspaceId, entityId, undefined, now)).controls;
  const attestations = await tx.select().from(cimaAssessmentAttestations).where(eq(cimaAssessmentAttestations.assessmentId, row.id));
  const byRef = new Map(attestations.filter((attestation) => !attestation.needsReattest).map((attestation) => [attestation.controlRef, attestation.result]));
  const covered = controls.filter((control) => control.packId === row.packId && control.status !== CONTROL_STATUS.notApplicable);
  const undecided = covered.filter((control) => control.applicability !== APPLICABILITY.applicable);
  const applicable = covered.filter((control) => control.applicability === APPLICABILITY.applicable);
  const unattested = applicable.filter((control) => !byRef.has(control.controlRef));
  if (undecided.length > 0 || unattested.length > 0) {
    throw new ValidationError(`Not complete: ${undecided.length} controls still to decide whether they apply, ${unattested.length} applicable controls not attested`);
  }
  const stale = applicable.filter((control) => byRef.get(control.controlRef) === ATTESTATION_RESULT.satisfied && (!isCurrentAndReviewed(control) || control.openFindings.length > 0));
  if (stale.length > 0) {
    throw new ValidationError(`Attest again: ${stale.map((control) => control.controlRef).join(', ')} no longer has current evidence a person has reviewed, or has an open finding, so it cannot stay satisfied`);
  }
}

/** AC1: the compliance owner or a contributor, signed in, submits a complete draft for approval. Its attestations are then fixed. */
export async function submitAssessment(db: AppDatabase, workspaceId: string, entityId: string, assessmentId: string, actor: Actor, caller: EntityCaller, now = new Date()): Promise<AssessmentRegister> {
  const submitter = person(actor);
  await db.transaction(async (tx) => {
    await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    const row = await assessmentRow(tx, workspaceId, entityId, assessmentId);
    await assertComplete(tx, workspaceId, entityId, row, now);
    await addParticipants(tx, row, [submitter.userId], ASSESSMENT_PART.submitted, now);
    await tx
      .update(cimaAssessments)
      .set({status: ASSESSMENT_STATUS.submitted, submittedByUserId: submitter.userId, submittedByName: submitter.name, submittedAt: now, updatedAt: now})
      .where(eq(cimaAssessments.id, assessmentId));
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.assessmentSubmitted, subjectKind: AUDIT_SUBJECT.cimaAssessment, subjectId: assessmentId, fromValue: ASSESSMENT_STATUS.draft, toValue: ASSESSMENT_STATUS.submitted}, actor, now);
  });
  return getAssessmentRegister(db, workspaceId, entityId, now);
}

/** The compliance owner or an independent reviewer, signed in, returns a submitted assessment to draft, saying why. */
export async function returnAssessment(db: AppDatabase, workspaceId: string, entityId: string, assessmentId: string, input: {note?: unknown}, actor: Actor, caller: EntityCaller, now = new Date()): Promise<AssessmentRegister> {
  person(actor);
  const note = longText(input.note, 'note');
  if (!note) {
    throw new ValidationError('Note: say what needs to change before it can be approved');
  }
  await db.transaction(async (tx) => {
    await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.approve);
    await assessmentRow(tx, workspaceId, entityId, assessmentId, [ASSESSMENT_STATUS.submitted]);
    await tx
      .update(cimaAssessments)
      .set({status: ASSESSMENT_STATUS.draft, submittedByUserId: null, submittedByName: null, submittedAt: null, returnNote: note, updatedAt: now})
      .where(eq(cimaAssessments.id, assessmentId));
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.assessmentReturned, subjectKind: AUDIT_SUBJECT.cimaAssessment, subjectId: assessmentId, fromValue: ASSESSMENT_STATUS.submitted, toValue: ASSESSMENT_STATUS.draft}, actor, now);
  });
  return getAssessmentRegister(db, workspaceId, entityId, now);
}

/**
 * AC1, T06: the compliance owner or an independent reviewer (or a tenant admin), signed in, approves a submitted
 * assessment: the sign-off. Never someone who worked on it (started, changed, attested or ever submitted it); where
 * independence is required, never someone named in its responsible personnel as it stands either, whatever their role
 * is now. Still refused while it is not complete.
 */
export async function approveAssessment(db: AppDatabase, workspaceId: string, entityId: string, assessmentId: string, actor: Actor, caller: EntityCaller, now = new Date()): Promise<AssessmentRegister> {
  const approver = person(actor);
  await db.transaction(async (tx) => {
    await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.approve);
    const row = await assessmentRow(tx, workspaceId, entityId, assessmentId, [ASSESSMENT_STATUS.submitted]);
    const worked = await tx
      .select({userId: cimaAssessmentParticipants.userId})
      .from(cimaAssessmentParticipants)
      .where(and(eq(cimaAssessmentParticipants.assessmentId, assessmentId), eq(cimaAssessmentParticipants.userId, approver.userId)));
    const named = await tx
      .select({userId: cimaAssessmentPersonnel.userId})
      .from(cimaAssessmentPersonnel)
      .where(and(eq(cimaAssessmentPersonnel.assessmentId, assessmentId), eq(cimaAssessmentPersonnel.userId, approver.userId)));
    const ineligible = ineligibleApprovers(
      worked.map((part) => part.userId),
      named.flatMap((entry) => entry.userId ?? []),
      row.requiresIndependence,
    );
    if (ineligible.includes(approver.userId)) {
      throw new ForbiddenError('You took part in this assessment: someone who took no part must approve it');
    }
    await assertComplete(tx, workspaceId, entityId, row, now);
    await tx
      .update(cimaAssessments)
      .set({status: ASSESSMENT_STATUS.approved, approvedByUserId: approver.userId, approvedByName: approver.name, approvedAt: now, updatedAt: now})
      .where(eq(cimaAssessments.id, assessmentId));
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.assessmentApproved, subjectKind: AUDIT_SUBJECT.cimaAssessment, subjectId: assessmentId, fromValue: ASSESSMENT_STATUS.submitted, toValue: ASSESSMENT_STATUS.approved}, actor, now);
  });
  return getAssessmentRegister(db, workspaceId, entityId, now);
}

/**
 * The compliance owner or a contributor, signed in, records a decision of the governing body: the day it was taken (not
 * in the future), what was decided and, optionally, the assessment it is about. Kept as minutes are: never changed.
 */
export async function recordBoardDecision(
  db: AppDatabase,
  workspaceId: string,
  entityId: string,
  input: {decidedOn?: unknown; title?: unknown; details?: unknown; assessmentId?: unknown},
  actor: Actor,
  caller: EntityCaller,
  now = new Date(),
): Promise<AssessmentRegister> {
  const recorder = person(actor);
  const decidedOn = strictDate(input.decidedOn, 'decidedOn');
  const title = requiredLine(input.title, 'title');
  const details = longText(input.details, 'details');
  await db.transaction(async (tx) => {
    const entity = await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    if (decidedOn > todayIn(entity.timeZone, now)) {
      throw new ValidationError('decidedOn cannot be in the future');
    }
    let assessmentId: string | null = null;
    if (input.assessmentId !== undefined && input.assessmentId !== null) {
      const [assessment] =
        typeof input.assessmentId === 'string' && isUuid(input.assessmentId)
          ? await tx.select({id: cimaAssessments.id}).from(cimaAssessments).where(and(eq(cimaAssessments.workspaceId, workspaceId), eq(cimaAssessments.entityId, entityId), eq(cimaAssessments.id, input.assessmentId)))
          : [];
      if (!assessment) {
        throw new ValidationError('assessmentId must be an assessment of this legal entity');
      }
      assessmentId = assessment.id;
    }
    const id = newId();
    await tx.insert(cimaBoardDecisions).values({id, workspaceId, entityId, assessmentId, decidedOn, title, details, recordedByUserId: recorder.userId, recordedByName: recorder.name, createdAt: now});
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.boardDecisionRecorded, subjectKind: AUDIT_SUBJECT.boardDecision, subjectId: id, toValue: decidedOn}, actor, now);
  });
  return getAssessmentRegister(db, workspaceId, entityId, now);
}

/** The compliance owner or a contributor, signed in, adds a follow-up action to a board decision: a title, an owner (a member) and a due date not before the decision. */
export async function addBoardAction(
  db: AppDatabase,
  workspaceId: string,
  entityId: string,
  decisionId: string,
  input: {title?: unknown; ownerUserId?: unknown; dueOn?: unknown},
  actor: Actor,
  caller: EntityCaller,
  now = new Date(),
): Promise<AssessmentRegister> {
  person(actor);
  const title = requiredLine(input.title, 'title');
  const dueOn = input.dueOn === undefined || input.dueOn === null ? null : strictDate(input.dueOn, 'dueOn');
  await db.transaction(async (tx) => {
    await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    const [decision] = isUuid(decisionId)
      ? await tx.select().from(cimaBoardDecisions).where(and(eq(cimaBoardDecisions.workspaceId, workspaceId), eq(cimaBoardDecisions.entityId, entityId), eq(cimaBoardDecisions.id, decisionId)))
      : [];
    if (!decision) {
      throw new NotFoundError(DECISION_NOT_FOUND);
    }
    if (dueOn && dueOn < decision.decidedOn) {
      throw new ValidationError(`dueOn cannot be before ${decision.decidedOn}, the day of the decision`);
    }
    const ownerUserId = input.ownerUserId === undefined ? null : await memberId(tx, workspaceId, input.ownerUserId);
    const id = newId();
    await tx.insert(cimaBoardActions).values({id, workspaceId, entityId, decisionId, title, ownerUserId, dueOn, createdAt: now, updatedAt: now});
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.boardActionAdded, subjectKind: AUDIT_SUBJECT.boardAction, subjectId: id, toValue: dueOn}, actor, now);
  });
  return getAssessmentRegister(db, workspaceId, entityId, now);
}

async function actionRow(tx: AppDatabase, workspaceId: string, entityId: string, actionId: string): Promise<ActionRow> {
  const [row] = isUuid(actionId)
    ? await tx
        .select()
        .from(cimaBoardActions)
        .where(and(eq(cimaBoardActions.workspaceId, workspaceId), eq(cimaBoardActions.entityId, entityId), eq(cimaBoardActions.id, actionId)))
        .for('update')
    : [];
  if (!row) {
    throw new NotFoundError(ACTION_NOT_FOUND);
  }
  if (row.status === BOARD_ACTION_STATUS.verified) {
    throw new ValidationError('This board action is verified: it is closed');
  }
  return row;
}

/** The compliance owner or a contributor, signed in, marks an open action done, with an optional note. It stays open until verified. */
export async function completeBoardAction(db: AppDatabase, workspaceId: string, entityId: string, actionId: string, input: {note?: unknown}, actor: Actor, caller: EntityCaller, now = new Date()): Promise<AssessmentRegister> {
  const completer = person(actor);
  const note = longText(input.note, 'note');
  await db.transaction(async (tx) => {
    await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    const row = await actionRow(tx, workspaceId, entityId, actionId);
    if (row.status !== BOARD_ACTION_STATUS.open) {
      throw new ValidationError('This board action is already completed: it waits for someone to verify it');
    }
    await tx
      .update(cimaBoardActions)
      .set({status: BOARD_ACTION_STATUS.completed, completionNote: note, completedByUserId: completer.userId, completedByName: completer.name, completedAt: now, updatedAt: now})
      .where(eq(cimaBoardActions.id, actionId));
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.boardActionCompleted, subjectKind: AUDIT_SUBJECT.boardAction, subjectId: actionId, fromValue: BOARD_ACTION_STATUS.open, toValue: BOARD_ACTION_STATUS.completed}, actor, now);
  });
  return getAssessmentRegister(db, workspaceId, entityId, now);
}

/** T06: the compliance owner or an independent reviewer (or a tenant admin), signed in, verifies a completed action, closing it. Never the action's owner or the person who completed it. */
export async function verifyBoardAction(db: AppDatabase, workspaceId: string, entityId: string, actionId: string, actor: Actor, caller: EntityCaller, now = new Date()): Promise<AssessmentRegister> {
  const verifier = person(actor);
  await db.transaction(async (tx) => {
    await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.approve);
    const row = await actionRow(tx, workspaceId, entityId, actionId);
    if (row.status !== BOARD_ACTION_STATUS.completed) {
      throw new ValidationError('Mark this board action completed before it can be verified');
    }
    if (row.completedByUserId === verifier.userId || row.ownerUserId === verifier.userId) {
      throw new ForbiddenError('You own or completed this action: someone else must verify it');
    }
    await tx
      .update(cimaBoardActions)
      .set({status: BOARD_ACTION_STATUS.verified, verifiedByUserId: verifier.userId, verifiedByName: verifier.name, verifiedAt: now, updatedAt: now})
      .where(eq(cimaBoardActions.id, actionId));
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.boardActionVerified, subjectKind: AUDIT_SUBJECT.boardAction, subjectId: actionId, fromValue: BOARD_ACTION_STATUS.completed, toValue: BOARD_ACTION_STATUS.verified}, actor, now);
  });
  return getAssessmentRegister(db, workspaceId, entityId, now);
}
