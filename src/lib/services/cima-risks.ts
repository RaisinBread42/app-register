import {and, asc, desc, eq, inArray} from 'drizzle-orm';
import {
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  DEFAULT_REVIEW_MONTHS,
  ENTITY_ACTION,
  HIGH_RISK_CRITICALITIES,
  PERSON_STATUS,
  REMOVED_EMAIL_DOMAIN,
  REVIEW_MONTHS_MAX,
  REVIEW_MONTHS_MIN,
  RISK_APPROVAL_NOTE,
  RISK_GAP,
  RISK_RATING_MAX,
  RISK_RATING_MIN,
  RISK_SCORE_MAX,
  RISK_TEXT_MAX_LENGTH,
  RISK_TITLE_MAX_LENGTH,
  RISK_TREATMENTS,
  TOLERANCE_APPROVAL_MAX_LENGTH,
  type ArrangementCriticality,
  type AuditAction,
  type RiskGap,
  type RiskTreatment,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {auditEvents, cimaRiskAssessors, cimaRiskPolicies, cimaRisks, people} from '@/lib/db/schema';
import {isIsoDateOnly} from '@/lib/notice-alerts';
import {actorColumns, type Actor} from './actor';
import {ForbiddenError, NotFoundError, ValidationError} from './errors';
import {assertMayRecord, entityToday, type EntityCaller, type NamedRef} from './legal-entities';
import {atMost, optionalDate, optionalLine, optionalText} from './validation';

/**
 * [99] A legal entity's risk register and risk policy (spec F05; R1 §6.1, R2 §6.5, §7.2.2). A risk is scored inherent and
 * residual, likelihood × impact (the product default), each 1–5; a rating not given is unknown, a gap. A residual score
 * above the tolerance the governing body approved escalates; with no approved tolerance, escalation is unknown, never
 * "within tolerance". Only people signed in themselves assess a risk (never an API key), and a person who changed none
 * of it since its last approval approves it (four eyes); changing the assessment, its owner or its review date clears
 * the approval. Dates are the entity's days, in its time zone. Every change is in the history: from/to for every field
 * but free text, which is named only.
 */

export type RiskView = {
  id: string;
  title: string;
  inherentLikelihood: number | null;
  inherentImpact: number | null;
  /** Likelihood × impact; null while either is unknown. */
  inherentScore: number | null;
  residualLikelihood: number | null;
  residualImpact: number | null;
  residualScore: number | null;
  rationale: string | null;
  controls: string | null;
  treatment: RiskTreatment | null;
  /** From People, by name only. */
  owner: NamedRef | null;
  reviewOn: string | null;
  /** Who last changed the assessment, when a person did. */
  assessedByUserId: string | null;
  /** Everyone who changed the assessment, its owner or its review date since its last approval: none of them may approve it. */
  assessorUserIds: string[];
  /** Everything an approval needs is recorded: both scores, a treatment, an owner and a review date not passed. */
  isReadyForApproval: boolean;
  approvedByName: string | null;
  approvedAt: Date | null;
  /** The residual score is above the approved tolerance; null when either is unknown. */
  isEscalated: boolean | null;
  gaps: RiskGap[];
  createdAt: Date;
  updatedAt: Date;
};

export type RiskPolicyView = {
  /** Null: the governing body has approved no tolerance yet, a gap. */
  tolerance: number | null;
  toleranceApprovedOn: string | null;
  toleranceApproval: string | null;
  /** AC4: the reassessment interval, a product policy: annual unless the entity changed it. */
  reviewMonths: number;
  /** For high-risk providers (critical or high criticality); null: the same as `reviewMonths`. */
  highRiskReviewMonths: number | null;
  isProductDefault: boolean;
};

export type RiskHistoryEvent = {id: string; occurredAt: Date; actor: string; action: AuditAction; note: string | null; fromValue: string | null; toValue: string | null};

export type RiskDetail = RiskView & {history: RiskHistoryEvent[]};

export type RiskRegister = {risks: RiskView[]; policy: RiskPolicyView};

const RISK_NOT_FOUND = 'Risk not found';

/** The risk fields a change can touch, by their API names. Changing one of `ASSESSMENT_FIELDS` clears the approval. */
const RISK_FIELDS = ['title', 'inherentLikelihood', 'inherentImpact', 'residualLikelihood', 'residualImpact', 'rationale', 'controls', 'treatment', 'ownerId', 'reviewOn'] as const;
type RiskField = (typeof RISK_FIELDS)[number];
/** What an approval covers: every field but the title. Only a person signed in themselves sets or changes one. */
const ASSESSMENT_FIELDS: readonly RiskField[] = RISK_FIELDS.filter((field) => field !== 'title');
/** Free text: a change names it, never its text. */
const RISK_NOTES: readonly RiskField[] = ['rationale', 'controls'];
type Risk = {[field in RiskField]: field extends 'title' ? string : field extends 'treatment' ? RiskTreatment | null : field extends 'reviewOn' | 'rationale' | 'controls' | 'ownerId' ? string | null : number | null};
type RiskInput = {[field in RiskField]?: unknown};

const POLICY_FIELDS = ['tolerance', 'toleranceApprovedOn', 'toleranceApproval', 'reviewMonths', 'highRiskReviewMonths'] as const;
type PolicyField = (typeof POLICY_FIELDS)[number];
type Policy = {tolerance: number | null; toleranceApprovedOn: string | null; toleranceApproval: string | null; reviewMonths: number; highRiskReviewMonths: number | null};
type PolicyInput = {[field in PolicyField]?: unknown};
/** A new tolerance is a new decision of the governing body: it comes with its own approval date and reference. */
const TOLERANCE_APPROVAL_FIELDS: readonly PolicyField[] = ['toleranceApprovedOn', 'toleranceApproval'];
const PRODUCT_DEFAULT_POLICY: Policy = {tolerance: null, toleranceApprovedOn: null, toleranceApproval: null, reviewMonths: DEFAULT_REVIEW_MONTHS, highRiskReviewMonths: null};

/** A whole number from `min` to `max`, or null when left out or empty. */
function optionalWhole(value: unknown, label: string, min: number, max: number): number | null {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new ValidationError(`${label} must be a whole number from ${min} to ${max}`);
  }
  return value;
}

const rating = (value: unknown, label: string) => optionalWhole(value, label, RISK_RATING_MIN, RISK_RATING_MAX);

function optionalNote(value: unknown, label: string): string | null {
  const text = optionalText(value, label);
  return text === null ? null : atMost(text, RISK_TEXT_MAX_LENGTH, label);
}

function personId(value: unknown): string | null {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (typeof value !== 'string' || !isUuid(value)) {
    throw new ValidationError('Owner must be a person id');
  }
  return value.toLowerCase();
}

function treatmentOf(value: unknown): RiskTreatment | null {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (typeof value !== 'string' || !(RISK_TREATMENTS as readonly string[]).includes(value)) {
    throw new ValidationError(`Treatment must be one of: ${RISK_TREATMENTS.join(', ')}`);
  }
  return value as RiskTreatment;
}

/** T05: the product default score is likelihood × impact (4 × 5 scores 20); unknown while either is unknown. */
export function riskScore(likelihood: number | null, impact: number | null): number | null {
  return likelihood === null || impact === null ? null : likelihood * impact;
}

/** A risk from `input`; a rating left out is unknown (null). Residual never scores above inherent: controls do not add risk. */
function newRisk(input: RiskInput): Risk {
  const title = optionalLine(input.title, 'title', RISK_TITLE_MAX_LENGTH);
  if (!title) {
    throw new ValidationError('Title is required');
  }
  const risk: Risk = {
    title,
    inherentLikelihood: rating(input.inherentLikelihood, 'Inherent likelihood'),
    inherentImpact: rating(input.inherentImpact, 'Inherent impact'),
    residualLikelihood: rating(input.residualLikelihood, 'Residual likelihood'),
    residualImpact: rating(input.residualImpact, 'Residual impact'),
    rationale: optionalNote(input.rationale, 'rationale'),
    controls: optionalNote(input.controls, 'controls'),
    treatment: treatmentOf(input.treatment),
    ownerId: personId(input.ownerId),
    reviewOn: optionalDate(input.reviewOn, 'review date'),
  };
  const inherent = riskScore(risk.inherentLikelihood, risk.inherentImpact);
  const residual = riskScore(risk.residualLikelihood, risk.residualImpact);
  if (inherent !== null && residual !== null && residual > inherent) {
    throw new ValidationError(`The residual score (${residual}) cannot be above the inherent score (${inherent}): controls do not add risk`);
  }
  return risk;
}

const isPassed = (date: string | null, today: string) => date !== null && date < today;

/**
 * What a risk is missing: each rating pair, its treatment, an accountable owner (one whose personal data was removed
 * counts as none), a review date and the approval of its assessment; and its review once the date has passed on
 * `today`, the entity's day. Moving the date on withdraws the approval, and the review the last approval set stays
 * overdue until someone approves the risk again.
 */
export function riskGaps(risk: Risk & {approvedAt: Date | null; approvedReviewOn: string | null}, isOwnerRemoved: boolean, today: string): RiskGap[] {
  const gaps: [boolean, RiskGap][] = [
    [riskScore(risk.inherentLikelihood, risk.inherentImpact) === null, RISK_GAP.inherentUnknown],
    [riskScore(risk.residualLikelihood, risk.residualImpact) === null, RISK_GAP.residualUnknown],
    [risk.treatment === null, RISK_GAP.treatmentMissing],
    [risk.ownerId === null || isOwnerRemoved, RISK_GAP.ownerMissing],
    [risk.reviewOn === null, RISK_GAP.reviewDateMissing],
    [isPassed(risk.reviewOn, today) || (risk.approvedAt === null && isPassed(risk.approvedReviewOn, today)), RISK_GAP.reviewOverdue],
    [risk.approvedAt === null, RISK_GAP.notApproved],
  ];
  return gaps.filter(([isMissing]) => isMissing).map(([, gap]) => gap);
}

/** What still stops an approval: every gap but the approval itself and a review the last approval left overdue. */
function gapsBeforeApproval(risk: Risk, isOwnerRemoved: boolean, today: string): RiskGap[] {
  return riskGaps({...risk, approvedAt: null, approvedReviewOn: null}, isOwnerRemoved, today).filter((gap) => gap !== RISK_GAP.notApproved);
}

/** T05: a residual score above the approved tolerance escalates. Unknown (null) while either is unknown: never a pass. */
export function isAboveTolerance(residualScore: number | null, tolerance: number | null): boolean | null {
  return residualScore === null || tolerance === null ? null : residualScore > tolerance;
}

/** `iso` (YYYY-MM-DD) plus whole months, kept to the last day of a shorter month (31 Jan + 1 month is 28 or 29 Feb). */
export function addMonthsIso(iso: string, months: number): string {
  if (!isIsoDateOnly(iso)) {
    throw new Error(`Invalid date: ${iso}`);
  }
  const [year, month, day] = iso.split('-').map(Number);
  const first = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(day, lastDay));
  return first.toISOString().slice(0, 10);
}

/** AC4, T05: the months until due diligence is reassessed: shorter for a high-risk provider when the policy says so. */
export function reviewMonthsFor(policy: Pick<Policy, 'reviewMonths' | 'highRiskReviewMonths'>, criticality: ArrangementCriticality | null): number {
  const isHighRisk = criticality !== null && HIGH_RISK_CRITICALITIES.includes(criticality);
  return isHighRisk && policy.highRiskReviewMonths !== null ? policy.highRiskReviewMonths : policy.reviewMonths;
}

/** A field's value as the history keeps it: text, or null for none. */
const historyValue = (value: unknown) => (value === null || value === undefined ? null : String(value));

async function recordEvent(
  tx: AppDatabase,
  workspaceId: string,
  event: {action: AuditAction; subjectKind: typeof AUDIT_SUBJECT.cimaRisk | typeof AUDIT_SUBJECT.legalEntity; subjectId: string; note?: string | null; fromValue?: string | null; toValue?: string | null},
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

/** One event per changed field with its earlier and new value; one naming the changed free-text fields, without their text. */
async function recordChanges<F extends string>(
  tx: AppDatabase,
  workspaceId: string,
  event: {action: AuditAction; subjectKind: typeof AUDIT_SUBJECT.cimaRisk | typeof AUDIT_SUBJECT.legalEntity; subjectId: string},
  changes: {changed: readonly F[]; notes: readonly F[]; before: Record<F, unknown>; after: Record<F, unknown>},
  actor: Actor,
  now: Date,
): Promise<void> {
  for (const field of changes.changed.filter((name) => !changes.notes.includes(name))) {
    await recordEvent(tx, workspaceId, {...event, note: field, fromValue: historyValue(changes.before[field]), toValue: historyValue(changes.after[field])}, actor, now);
  }
  const notes = changes.changed.filter((name) => changes.notes.includes(name));
  if (notes.length > 0) {
    await recordEvent(tx, workspaceId, {...event, note: notes.join(', ')}, actor, now);
  }
}

/** An owner being set is an active person of this workspace, locked until the write commits. */
async function assertOwner(tx: AppDatabase, workspaceId: string, ownerId: string | null): Promise<void> {
  if (!ownerId) {
    return;
  }
  const [found] = await tx
    .select({id: people.id})
    .from(people)
    .where(and(eq(people.workspaceId, workspaceId), eq(people.id, ownerId), eq(people.status, PERSON_STATUS.active)))
    .for('share');
  if (!found) {
    throw new ValidationError('The owner must be an active person in this workspace');
  }
}

/** A review date being set is today or later: a date already passed would be overdue on the day it is set. */
function assertReviewAhead(reviewOn: string | null, today: string): void {
  if (isPassed(reviewOn, today)) {
    throw new ValidationError('The review date cannot be in the past');
  }
}

/** A person signed in themselves, never an API key: what assessing and approving need. AI agents never reach CIMA (`entityCaller`). */
function signedIn(actor: Actor, what: string): string {
  if (!actor.userId) {
    throw new ForbiddenError(`Only a person signed in to App Register can ${what}, not an API key`);
  }
  return actor.userId;
}

/** [99] Four eyes: the person changing the assessment is one of those who may not approve it until someone else does. */
async function addAssessor(tx: AppDatabase, workspaceId: string, entityId: string, riskId: string, userId: string, now: Date): Promise<void> {
  await tx.insert(cimaRiskAssessors).values({id: newId(), workspaceId, entityId, riskId, userId, createdAt: now}).onConflictDoNothing();
}

/** The entity's risk policy, or the product default (annual reassessment, no tolerance) until someone sets it. */
export async function riskPolicyOf(db: AppDatabase, workspaceId: string, entityId: string): Promise<RiskPolicyView> {
  const [row] = await db
    .select()
    .from(cimaRiskPolicies)
    .where(and(eq(cimaRiskPolicies.workspaceId, workspaceId), eq(cimaRiskPolicies.entityId, entityId)));
  const policy = row ?? PRODUCT_DEFAULT_POLICY;
  return {
    tolerance: policy.tolerance,
    toleranceApprovedOn: policy.toleranceApprovedOn,
    toleranceApproval: policy.toleranceApproval,
    reviewMonths: policy.reviewMonths,
    highRiskReviewMonths: policy.highRiskReviewMonths,
    isProductDefault: policy.reviewMonths === DEFAULT_REVIEW_MONTHS && policy.highRiskReviewMonths === null,
  };
}

/** The risks of an entity (or the one named), escalated first, then the highest residual score. */
async function riskViews(db: AppDatabase, workspaceId: string, entityId: string, tolerance: number | null, riskId?: string): Promise<RiskView[]> {
  const rows = await db
    .select({risk: cimaRisks, ownerName: people.name, ownerEmail: people.email})
    .from(cimaRisks)
    .leftJoin(people, eq(people.id, cimaRisks.ownerId))
    .where(and(eq(cimaRisks.workspaceId, workspaceId), eq(cimaRisks.entityId, entityId), riskId ? eq(cimaRisks.id, riskId) : undefined))
    .orderBy(asc(cimaRisks.title), asc(cimaRisks.id));
  const assessors = await db
    .select({riskId: cimaRiskAssessors.riskId, userId: cimaRiskAssessors.userId})
    .from(cimaRiskAssessors)
    .where(and(eq(cimaRiskAssessors.workspaceId, workspaceId), eq(cimaRiskAssessors.entityId, entityId)))
    .orderBy(asc(cimaRiskAssessors.createdAt), asc(cimaRiskAssessors.userId));
  const today = await entityToday(db, workspaceId, entityId, new Date());
  const views = rows.map(({risk, ownerName, ownerEmail}): RiskView => {
    const residualScore = riskScore(risk.residualLikelihood, risk.residualImpact);
    const isOwnerRemoved = ownerEmail?.endsWith(`@${REMOVED_EMAIL_DOMAIN}`) ?? false;
    return {
      id: risk.id,
      title: risk.title,
      inherentLikelihood: risk.inherentLikelihood,
      inherentImpact: risk.inherentImpact,
      inherentScore: riskScore(risk.inherentLikelihood, risk.inherentImpact),
      residualLikelihood: risk.residualLikelihood,
      residualImpact: risk.residualImpact,
      residualScore,
      rationale: risk.rationale,
      controls: risk.controls,
      treatment: risk.treatment,
      owner: risk.ownerId && ownerName !== null ? {id: risk.ownerId, name: ownerName} : null,
      reviewOn: risk.reviewOn,
      assessedByUserId: risk.assessedByUserId,
      assessorUserIds: assessors.filter((row) => row.riskId === risk.id).map((row) => row.userId),
      isReadyForApproval: gapsBeforeApproval(risk, isOwnerRemoved, today).length === 0,
      approvedByName: risk.approvedByName,
      approvedAt: risk.approvedAt,
      isEscalated: isAboveTolerance(residualScore, tolerance),
      gaps: riskGaps(risk, isOwnerRemoved, today),
      createdAt: risk.createdAt,
      updatedAt: risk.updatedAt,
    };
  });
  return views.sort((a, b) => Number(b.isEscalated === true) - Number(a.isEscalated === true) || (b.residualScore ?? 0) - (a.residualScore ?? 0));
}

/** The Risks tab: every risk of the entity and its policy. Callers check access first. */
export async function riskRegister(db: AppDatabase, workspaceId: string, entityId: string): Promise<RiskRegister> {
  const policy = await riskPolicyOf(db, workspaceId, entityId);
  return {risks: await riskViews(db, workspaceId, entityId, policy.tolerance), policy};
}

/** The entity a risk of this workspace belongs to; a 404 when unknown, or when it is not the entity in the path. */
async function riskEntity(db: AppDatabase, workspaceId: string, riskId: string, entityId?: string): Promise<string> {
  const [row] = isUuid(riskId)
    ? await db
        .select({entityId: cimaRisks.entityId})
        .from(cimaRisks)
        .where(and(eq(cimaRisks.workspaceId, workspaceId), eq(cimaRisks.id, riskId), entityId ? eq(cimaRisks.entityId, entityId) : undefined))
    : [];
  if (!row) {
    throw new NotFoundError(RISK_NOT_FOUND);
  }
  return row.entityId;
}

/** One risk with its history, newest change first. Callers check access to the entity first. */
export async function getRisk(db: AppDatabase, workspaceId: string, riskId: string, entityId?: string): Promise<RiskDetail> {
  const ownEntityId = await riskEntity(db, workspaceId, riskId, entityId);
  const policy = await riskPolicyOf(db, workspaceId, ownEntityId);
  const [risk] = await riskViews(db, workspaceId, ownEntityId, policy.tolerance, riskId.toLowerCase());
  const history = await db
    .select({id: auditEvents.id, occurredAt: auditEvents.occurredAt, actor: auditEvents.actor, action: auditEvents.action, note: auditEvents.note, fromValue: auditEvents.fromValue, toValue: auditEvents.toValue})
    .from(auditEvents)
    .where(and(eq(auditEvents.workspaceId, workspaceId), eq(auditEvents.subjectKind, AUDIT_SUBJECT.cimaRisk), eq(auditEvents.subjectId, risk.id)))
    .orderBy(desc(auditEvents.seq));
  return {...risk, history: history.map((event) => ({...event, action: event.action as AuditAction}))};
}

/**
 * AC1: a contributor, the compliance owner or a tenant admin records a risk. A rating left out is unknown, a gap. An API
 * key records a title only: assessing it is a person's (403), as they may then not approve it.
 */
export async function createRisk(db: AppDatabase, workspaceId: string, entityId: string, input: RiskInput, actor: Actor, caller: EntityCaller, now = new Date()): Promise<RiskDetail> {
  const risk = newRisk(input);
  const isAssessed = ASSESSMENT_FIELDS.some((field) => risk[field] !== null);
  if (isAssessed) {
    signedIn(actor, 'assess a risk');
  }
  const id = newId();
  await db.transaction(async (tx) => {
    await assertMayRecord(tx, workspaceId, entityId, caller);
    assertReviewAhead(risk.reviewOn, await entityToday(tx, workspaceId, entityId, now));
    await assertOwner(tx, workspaceId, risk.ownerId);
    await tx.insert(cimaRisks).values({id, workspaceId, entityId, ...risk, assessedByUserId: actor.userId ?? null, createdAt: now, updatedAt: now});
    if (isAssessed && actor.userId) {
      await addAssessor(tx, workspaceId, entityId, id, actor.userId, now);
    }
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.riskAdded, subjectKind: AUDIT_SUBJECT.cimaRisk, subjectId: id}, actor, now);
  });
  return getRisk(db, workspaceId, id, entityId);
}

/**
 * AC1: only the fields sent change, each kept in the history (free text by name only). Changing the assessment, its owner
 * or its review date is a person's (403 for an API key): it clears the approval, and the caller may not approve it until
 * someone else has. An owner who has since left is kept when sent back unchanged.
 */
export async function updateRisk(db: AppDatabase, workspaceId: string, entityId: string, riskId: string, input: RiskInput, actor: Actor, caller: EntityCaller, now = new Date()): Promise<RiskDetail> {
  await riskEntity(db, workspaceId, riskId, entityId);
  await db.transaction(async (tx) => {
    await assertMayRecord(tx, workspaceId, entityId, caller);
    const [row] = await tx.select().from(cimaRisks).where(eq(cimaRisks.id, riskId.toLowerCase())).for('no key update');
    const after = newRisk({...row, ...input});
    const changed = RISK_FIELDS.filter((field) => row[field] !== after[field]);
    if (changed.length === 0) {
      return;
    }
    const isReassessed = changed.some((field) => ASSESSMENT_FIELDS.includes(field));
    const assessorId = isReassessed ? signedIn(actor, 'assess a risk') : null;
    if (changed.includes('ownerId')) {
      await assertOwner(tx, workspaceId, after.ownerId);
    }
    if (changed.includes('reviewOn')) {
      assertReviewAhead(after.reviewOn, await entityToday(tx, workspaceId, entityId, now));
    }
    const approval = assessorId ? {assessedByUserId: assessorId, approvedByUserId: null, approvedByName: null, approvedAt: null} : {};
    await tx.update(cimaRisks).set({...after, ...approval, updatedAt: now}).where(eq(cimaRisks.id, row.id));
    if (assessorId) {
      await addAssessor(tx, workspaceId, entityId, row.id, assessorId, now);
    }
    await recordChanges(tx, workspaceId, {action: AUDIT_ACTION.riskChanged, subjectKind: AUDIT_SUBJECT.cimaRisk, subjectId: row.id}, {changed, notes: RISK_NOTES, before: row, after}, actor, now);
    if (assessorId && row.approvedAt) {
      await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.riskChanged, subjectKind: AUDIT_SUBJECT.cimaRisk, subjectId: row.id, note: RISK_APPROVAL_NOTE, fromValue: historyValue(row.approvedByUserId), toValue: null}, actor, now);
    }
  });
  return getRisk(db, workspaceId, riskId, entityId);
}

/**
 * AC1: a compliance owner, an independent reviewer or a tenant admin, signed in themselves, approves a risk's assessment.
 * Never someone who changed it since its last approval (403), and only a complete one: both scores, a treatment, an
 * owner and a review date not passed. Approving clears the list of who changed it and sets the review it covers. A
 * repeat is refused (400): it is approved already.
 */
export async function approveRisk(db: AppDatabase, workspaceId: string, entityId: string, riskId: string, actor: Actor, caller: EntityCaller, now = new Date()): Promise<RiskDetail> {
  const approverId = signedIn(actor, 'approve a risk');
  await riskEntity(db, workspaceId, riskId, entityId);
  await db.transaction(async (tx) => {
    await assertMayRecord(tx, workspaceId, entityId, caller, ENTITY_ACTION.approve);
    const [row] = await tx.select().from(cimaRisks).where(eq(cimaRisks.id, riskId.toLowerCase())).for('no key update');
    if (row.approvedAt) {
      throw new ValidationError('This risk is approved already: change its assessment to have it approved again');
    }
    const [isAssessor] = await tx
      .select({userId: cimaRiskAssessors.userId})
      .from(cimaRiskAssessors)
      .where(and(eq(cimaRiskAssessors.riskId, row.id), eq(cimaRiskAssessors.userId, approverId)));
    if (isAssessor) {
      throw new ForbiddenError('You changed this risk since it was last approved: someone else must approve it');
    }
    const [owner] = row.ownerId ? await tx.select({email: people.email, status: people.status}).from(people).where(eq(people.id, row.ownerId)) : [];
    const isOwnerRemoved = !owner || owner.email.endsWith(`@${REMOVED_EMAIL_DOMAIN}`);
    const missing = gapsBeforeApproval(row, isOwnerRemoved, await entityToday(tx, workspaceId, entityId, now));
    if (missing.length > 0) {
      throw new ValidationError(`This risk cannot be approved until it is complete: ${missing.join(', ')}`);
    }
    await tx.update(cimaRisks).set({approvedByUserId: approverId, approvedByName: actor.name, approvedAt: now, approvedReviewOn: row.reviewOn, updatedAt: now}).where(eq(cimaRisks.id, row.id));
    await tx.delete(cimaRiskAssessors).where(eq(cimaRiskAssessors.riskId, row.id));
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.riskApproved, subjectKind: AUDIT_SUBJECT.cimaRisk, subjectId: row.id, toValue: historyValue(riskScore(row.residualLikelihood, row.residualImpact))}, actor, now);
  });
  return getRisk(db, workspaceId, riskId, entityId);
}

/** A tolerance comes with when the governing body approved it (never after `today`, the entity's day) and the decision that did. */
function newPolicy(input: Policy, today: string): Policy {
  const tolerance = optionalWhole(input.tolerance, 'Tolerance', RISK_RATING_MIN, RISK_SCORE_MAX);
  const toleranceApprovedOn = optionalDate(input.toleranceApprovedOn, 'tolerance approval date');
  const toleranceApproval = optionalLine(input.toleranceApproval, 'tolerance approval', TOLERANCE_APPROVAL_MAX_LENGTH);
  if ((tolerance === null) !== (toleranceApprovedOn === null) || (tolerance === null) !== (toleranceApproval === null)) {
    throw new ValidationError('A tolerance needs the date the governing body approved it and the decision that approved it, such as its minutes');
  }
  if (toleranceApprovedOn !== null && toleranceApprovedOn > today) {
    throw new ValidationError('The tolerance approval date cannot be in the future');
  }
  const reviewMonths = optionalWhole(input.reviewMonths, 'Review interval', REVIEW_MONTHS_MIN, REVIEW_MONTHS_MAX) ?? DEFAULT_REVIEW_MONTHS;
  const highRiskReviewMonths = optionalWhole(input.highRiskReviewMonths, 'High-risk review interval', REVIEW_MONTHS_MIN, REVIEW_MONTHS_MAX);
  if (highRiskReviewMonths !== null && highRiskReviewMonths > reviewMonths) {
    throw new ValidationError('The high-risk review interval cannot be longer than the review interval');
  }
  return {tolerance, toleranceApprovedOn, toleranceApproval, reviewMonths, highRiskReviewMonths};
}

/**
 * The compliance owner or a tenant admin, signed in themselves, records the tolerance the governing body approved and
 * the reassessment policy. A new tolerance needs its new approval date and reference in the same request (400
 * otherwise): an earlier decision never approves a different value. Only the fields sent change, each kept in the
 * history from and to.
 */
export async function updateRiskPolicy(db: AppDatabase, workspaceId: string, entityId: string, input: PolicyInput, actor: Actor, caller: EntityCaller, now = new Date()): Promise<RiskPolicyView> {
  signedIn(actor, 'record the risk policy');
  await db.transaction(async (tx) => {
    await assertMayRecord(tx, workspaceId, entityId, caller, ENTITY_ACTION.manage);
    const [row] = await tx.select().from(cimaRiskPolicies).where(eq(cimaRiskPolicies.entityId, entityId)).for('no key update');
    const before = row ?? PRODUCT_DEFAULT_POLICY;
    const sent = Object.fromEntries(POLICY_FIELDS.filter((field) => field in input).map((field) => [field, input[field]]));
    const after = newPolicy({...before, ...sent} as Policy, await entityToday(tx, workspaceId, entityId, now));
    const changed = POLICY_FIELDS.filter((field) => before[field] !== after[field]);
    if (changed.length === 0) {
      return;
    }
    const isNewTolerance = changed.includes('tolerance') && after.tolerance !== null;
    if (isNewTolerance && !TOLERANCE_APPROVAL_FIELDS.every((field) => field in input && changed.includes(field))) {
      throw new ValidationError('A new tolerance needs the date and the reference of the governing body decision that approved it, both new, sent with it');
    }
    await tx
      .insert(cimaRiskPolicies)
      .values({id: newId(), workspaceId, entityId, ...after, createdAt: now, updatedAt: now})
      .onConflictDoUpdate({target: cimaRiskPolicies.entityId, set: {...after, updatedAt: now}});
    await recordChanges(tx, workspaceId, {action: AUDIT_ACTION.riskPolicyChanged, subjectKind: AUDIT_SUBJECT.legalEntity, subjectId: entityId}, {changed, notes: [], before, after}, actor, now);
  });
  return riskPolicyOf(db, workspaceId, entityId);
}

/** A repeated change or approval answers with the risk as it is now (`replayBody`), found by its id alone. */
export async function getRiskById(db: AppDatabase, workspaceId: string, riskId: string): Promise<RiskDetail> {
  return getRisk(db, workspaceId, riskId);
}

/** [99] The risks the people own on the entities named: for a leaver's footprint. */
export async function risksOwnedBy(db: AppDatabase, workspaceId: string, personIds: string[], entityIds: string[]) {
  if (personIds.length === 0 || entityIds.length === 0) {
    return [];
  }
  return db
    .select({id: cimaRisks.id, ownerId: cimaRisks.ownerId, entityId: cimaRisks.entityId, title: cimaRisks.title})
    .from(cimaRisks)
    .where(and(eq(cimaRisks.workspaceId, workspaceId), inArray(cimaRisks.ownerId, personIds), inArray(cimaRisks.entityId, entityIds)))
    .orderBy(asc(cimaRisks.title), asc(cimaRisks.id));
}
