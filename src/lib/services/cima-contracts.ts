import {and, asc, desc, eq, inArray} from 'drizzle-orm';
import {
  AGREEMENT_ARRANGEMENTS_MAX,
  AGREEMENT_DATE_MAX_YEAR,
  AGREEMENT_DATE_MIN_YEAR,
  AGREEMENT_GAP,
  AGREEMENT_TEXT_MAX_LENGTH,
  AGREEMENT_TITLE_MAX_LENGTH,
  ARRANGEMENT_STATUS,
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  CLAUSE_GAP,
  CLAUSE_SOURCE,
  CLAUSE_SOURCES,
  CLAUSE_STATUS,
  CLAUSE_STATUSES,
  CONTRACT_CLAUSE,
  CONTRACT_CLAUSES,
  CONTRACT_NOTICE_PERIOD_MAX_DAYS,
  CONTRACT_REMINDER_MAX_DAYS,
  CONTRACT_REMINDERS_MAX,
  CURRENCY_CODE_PATTERN,
  ENTITY_ACTION,
  NOTICE_ALERT_OFFSET_DAYS,
  OBLIGATION_STATUS,
  PERSON_STATUS,
  REMOVED_EMAIL_DOMAIN,
  RENEWAL_TYPE,
  RENEWAL_TYPES,
  type AgreementGap,
  type ArrangementStatus,
  type AuditAction,
  type ClauseGap,
  type ClauseSource,
  type ClauseStatus,
  type ContractClause,
  type EntityAction,
  type ObligationStatus,
  type RenewalType,
} from '@/lib/constants';
import {cancellationDeadline, isDeadlinePassed, todayIn} from '@/lib/contract-dates';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {
  auditEvents,
  cimaAgreementArrangements,
  cimaAgreementClauses,
  cimaAgreementObligations,
  cimaAgreementVersions,
  cimaAgreements,
  cimaArrangements,
  cimaContractReminderOffsets,
  cimaProviders,
  legalEntities,
  people,
} from '@/lib/db/schema';
import {alertDatesBeforeNoticeDeadline} from '@/lib/notice-alerts';
import {actorColumns, type Actor} from './actor';
import {ForbiddenError, NotFoundError, ValidationError} from './errors';
import {assertEntityAccess, type EntityCaller, type NamedRef} from './legal-entities';
import {atMost, optionalDate, optionalLine, optionalText} from './validation';

/**
 * [98] CIMA contract obligations and renewals (spec F04). An agreement is with one [97] provider and covers some of its
 * outsourcing arrangements; its terms are numbered versions (as app contracts are, [34]), each with its own clause
 * checklist, so a new version never overwrites an earlier review. The notice deadline is the end date less the notice
 * period, worked out by `contract-dates.ts` as the Licences tab does, and its reminders fall the entity's reminder
 * offsets before it (the notice alerts' 90/60/30 unless the entity set its own); [102] sends them. Only a signed-in
 * person records a clause. A clause read by an AI, and audit and regulator access marked not applicable, stay unverified
 * until another person approves them, never the one who recorded them. Moving an overdue obligation later is an approval
 * too. Every change is an audit event: one per field with its earlier and new value (a person by id), free text by name
 * only. Every write checks the caller's entity role again inside its own transaction, and an archived entity, a
 * superseded version and a met obligation are closed to writes.
 */

export type ReminderView = {offsetDays: number; dueOn: string};

export type ClauseView = {
  id: string;
  clause: ContractClause;
  status: ClauseStatus;
  pageReference: string | null;
  evidence: string | null;
  source: ClauseSource | null;
  recordedBy: string | null;
  recordedByUserId: string | null;
  recordedAt: Date | null;
  approvedBy: string | null;
  approvedAt: Date | null;
  /** Recorded by a signed-in person as their own reading, or approved by one. */
  isVerified: boolean;
  /** Who stands behind it: the approver, else the person who recorded it when that is verified. */
  reviewer: string | null;
  gap: ClauseGap | null;
};

export type AgreementVersionView = {
  id: string;
  /** 1 for the first version, in the order versions were written. */
  number: number;
  reference: string | null;
  startsOn: string | null;
  endsOn: string | null;
  renewalType: RenewalType | null;
  noticePeriodDays: number | null;
  currency: string | null;
  annualCostCents: number | null;
  noticeDeadline: string | null;
  createdBy: string;
  createdAt: Date;
  clauses: ClauseView[];
};

export type ObligationView = {
  id: string;
  description: string;
  /** From People, by name only; null (or someone whose personal data was removed) is a gap. */
  owner: NamedRef | null;
  dueOn: string;
  status: ObligationStatus;
  metOn: string | null;
  isOverdue: boolean;
};

export type AgreementView = {
  id: string;
  providerId: string;
  providerName: string;
  title: string;
  owner: NamedRef | null;
  arrangements: {id: string; service: string; status: ArrangementStatus}[];
  current: AgreementVersionView;
  versionCount: number;
  noticeDeadline: string | null;
  /** The notice deadline's day is over in the entity's time zone. */
  isNoticeDeadlinePassed: boolean;
  reminders: ReminderView[];
  obligations: ObligationView[];
  gaps: AgreementGap[];
  createdAt: Date;
  updatedAt: Date;
};

export type AgreementHistoryEvent = {
  id: string;
  occurredAt: Date;
  actor: string;
  action: AuditAction;
  clauseId: string | null;
  obligationId: string | null;
  note: string | null;
  fromValue: string | null;
  toValue: string | null;
};

export type AgreementDetail = AgreementView & {versions: AgreementVersionView[]; history: AgreementHistoryEvent[]};

export type ContractReminders = {offsetDays: number[]; isDefault: boolean};

export type ContractRegister = {agreements: AgreementView[]; reminders: ContractReminders};

const AGREEMENT_NOT_FOUND = 'Agreement not found';
const CLAUSE_NOT_FOUND = 'Clause not found';
const OBLIGATION_NOT_FOUND = 'Obligation not found';
const IN_WRITE = {isLocked: true};

/** The terms a version holds, by their API names, in the order the history lists them. */
const TERM_FIELDS = ['reference', 'startsOn', 'endsOn', 'renewalType', 'noticePeriodDays', 'currency', 'annualCostCents'] as const;
type Terms = {
  reference: string | null;
  startsOn: string | null;
  endsOn: string | null;
  renewalType: RenewalType | null;
  noticePeriodDays: number | null;
  currency: string | null;
  annualCostCents: number | null;
};
type TermsInput = {[field in (typeof TERM_FIELDS)[number]]?: unknown};
const NO_TERMS: Terms = {reference: null, startsOn: null, endsOn: null, renewalType: null, noticePeriodDays: null, currency: null, annualCostCents: null};

type AgreementInput = TermsInput & {providerId?: unknown; title?: unknown; ownerId?: unknown; arrangementIds?: unknown};
const AGREEMENT_FIELDS = ['title', 'ownerId', 'arrangementIds'] as const;
const CLAUSE_FIELDS = ['status', 'source', 'pageReference', 'evidence'] as const;
const OBLIGATION_FIELDS = ['description', 'ownerId', 'dueOn'] as const;
/** Free text: a change names the field, never its text. */
const FREE_TEXT: readonly string[] = ['title', 'reference', 'pageReference', 'evidence', 'description'];

const CURRENCIES = new Set(Intl.supportedValuesOf('currency'));

function requiredLine(value: unknown, label: string, max: number): string {
  const line = optionalLine(value, label, max);
  if (!line) {
    throw new ValidationError(`${label[0].toUpperCase()}${label.slice(1)} is required`);
  }
  return line;
}

function optionalNote(value: unknown, label: string): string | null {
  const text = optionalText(value, label);
  return text === null ? null : atMost(text, AGREEMENT_TEXT_MAX_LENGTH, label);
}

function nullOrOneOf<T extends string>(value: unknown, allowed: readonly T[], label: string): T | null {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new ValidationError(`${label} must be one of: ${allowed.join(', ')}`);
  }
  return value as T;
}

function wholeNumber(value: unknown, label: string, max: number): number | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > max) {
    throw new ValidationError(`${label} must be a whole number from 0 to ${max}`);
  }
  return value;
}

/** An ISO 4217 code the runtime knows, upper case; anything else is refused. */
function currencyCode(value: unknown): string | null {
  const text = optionalText(value, 'currency');
  if (text === null) {
    return null;
  }
  const code = text.toUpperCase();
  if (!CURRENCY_CODE_PATTERN.test(code) || !CURRENCIES.has(code)) {
    throw new ValidationError('Currency must be an ISO 4217 code, such as KYD or USD');
  }
  return code;
}

function personId(value: unknown, label: string): string | null {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (typeof value !== 'string' || !isUuid(value)) {
    throw new ValidationError(`${label} must be a person id`);
  }
  return value.toLowerCase();
}

function idList(value: unknown, label: string, max: number): string[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value) || value.some((id) => typeof id !== 'string' || !isUuid(id))) {
    throw new ValidationError(`${label} must be a list of ids`);
  }
  const ids = [...new Set((value as string[]).map((id) => id.toLowerCase()))].sort();
  if (ids.length > max) {
    throw new ValidationError(`${label} name at most ${max} ids`);
  }
  return ids;
}

/** A strict ISO date in a year from AGREEMENT_DATE_MIN_YEAR to AGREEMENT_DATE_MAX_YEAR, or null when none is sent. */
function contractDate(value: unknown, label: string): string | null {
  const date = optionalDate(value, label);
  const year = date === null ? null : Number(date.slice(0, 4));
  if (year !== null && (year < AGREEMENT_DATE_MIN_YEAR || year > AGREEMENT_DATE_MAX_YEAR)) {
    throw new ValidationError(`The ${label} must be in a year from ${AGREEMENT_DATE_MIN_YEAR} to ${AGREEMENT_DATE_MAX_YEAR}`);
  }
  return date;
}

/** A version's terms from `input`; a field left out is unknown, and shows as a gap. */
function newTerms(input: TermsInput): Terms {
  const terms: Terms = {
    reference: optionalLine(input.reference, 'reference', AGREEMENT_TITLE_MAX_LENGTH),
    startsOn: contractDate(input.startsOn, 'start date'),
    endsOn: contractDate(input.endsOn, 'end date'),
    renewalType: nullOrOneOf(input.renewalType, RENEWAL_TYPES, 'Renewal type'),
    noticePeriodDays: wholeNumber(input.noticePeriodDays, 'Notice period (days)', CONTRACT_NOTICE_PERIOD_MAX_DAYS),
    currency: currencyCode(input.currency),
    annualCostCents: wholeNumber(input.annualCostCents, 'Annual cost (cents)', Number.MAX_SAFE_INTEGER),
  };
  if (terms.startsOn && terms.endsOn && terms.endsOn < terms.startsOn) {
    throw new ValidationError('The end date must be on or after the start date');
  }
  return terms;
}

/** T04: the end date less the notice period, by the Licences tab's contract maths; none without both. */
export function noticeDeadlineOf(terms: Pick<Terms, 'endsOn' | 'noticePeriodDays'>): string | null {
  return cancellationDeadline({renewalDate: terms.endsOn, noticePeriodDays: terms.noticePeriodDays, deadlineOverride: null});
}

/** T04, AC4: each reminder falls its offset before the notice deadline (never the end date), largest offset first. */
export function remindersFor(noticeDeadline: string | null, offsetDays: readonly number[]): ReminderView[] {
  if (!noticeDeadline) {
    return [];
  }
  const dates = alertDatesBeforeNoticeDeadline(noticeDeadline, offsetDays);
  return offsetDays.map((offset, index) => ({offsetDays: offset, dueOn: dates[index]}));
}

type ClauseRow = typeof cimaAgreementClauses.$inferSelect;

/**
 * T04: what only counts once another person approves it: an AI's reading, one recorded without a signed-in person
 * (before recording needed one), and audit and regulator access marked not applicable (the regulator's own access).
 */
const needsApproval = (row: ClauseRow) =>
  row.source === CLAUSE_SOURCE.ai || row.recordedByUserId === null || (row.clause === CONTRACT_CLAUSE.auditAccess && row.status === CLAUSE_STATUS.notApplicable);

/** Approved by a person, or recorded by a signed-in person as their own reading of a clause that needs no approval. */
const isVerifiedClause = (row: ClauseRow) => row.approvedAt !== null || !needsApproval(row);

/** T04: why a clause is a gap, or null: missing, pending, or not yet verified by a person. */
export function clauseGap(row: Pick<ClauseRow, 'status'> & {isVerified: boolean}): ClauseGap | null {
  if (row.status === CLAUSE_STATUS.pending) {
    return CLAUSE_GAP.pending;
  }
  if (!row.isVerified) {
    return CLAUSE_GAP.unverified;
  }
  return row.status === CLAUSE_STATUS.missing ? CLAUSE_GAP.missing : null;
}

function clauseView(row: ClauseRow): ClauseView {
  const isVerified = isVerifiedClause(row);
  return {
    id: row.id,
    clause: row.clause,
    status: row.status,
    pageReference: row.pageReference,
    evidence: row.evidence,
    source: row.source,
    recordedBy: row.recordedBy,
    recordedByUserId: row.recordedByUserId,
    recordedAt: row.recordedAt,
    approvedBy: row.approvedBy,
    approvedAt: row.approvedAt,
    isVerified,
    reviewer: row.approvedBy ?? (isVerified ? row.recordedBy : null),
    gap: clauseGap({status: row.status, isVerified}),
  };
}

/** A field's value as the history keeps it: text, ids separated by spaces, or null for none. */
function historyValue(value: unknown): string | null {
  if (value === null || value === undefined || (Array.isArray(value) && value.length === 0)) {
    return null;
  }
  return Array.isArray(value) ? value.join(' ') : String(value);
}

const sameValue = (a: unknown, b: unknown) => (Array.isArray(a) && Array.isArray(b) ? a.join() === b.join() : a === b);

type SubjectKind = typeof AUDIT_SUBJECT.cimaAgreement | typeof AUDIT_SUBJECT.agreementClause | typeof AUDIT_SUBJECT.agreementObligation | typeof AUDIT_SUBJECT.legalEntity;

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

/** One event per changed field with its earlier and new value, and one naming the changed free text, without it. */
async function recordChanges<F extends string>(
  tx: AppDatabase,
  workspaceId: string,
  event: {action: AuditAction; subjectKind: SubjectKind; subjectId: string},
  changes: {changed: readonly F[]; before: Record<F, unknown>; after: Record<F, unknown>},
  actor: Actor,
  now: Date,
): Promise<void> {
  for (const field of changes.changed.filter((name) => !FREE_TEXT.includes(name))) {
    await recordEvent(tx, workspaceId, {...event, note: field, fromValue: historyValue(changes.before[field]), toValue: historyValue(changes.after[field])}, actor, now);
  }
  const notes = changes.changed.filter((name) => FREE_TEXT.includes(name));
  if (notes.length > 0) {
    await recordEvent(tx, workspaceId, {...event, note: notes.join(', ')}, actor, now);
  }
}

/** The caller may do `action` on the entity (checked again, locked, in this transaction), and the entity is not archived. */
async function assertOpenEntity(tx: AppDatabase, workspaceId: string, entityId: string, caller: EntityCaller, action: EntityAction): Promise<void> {
  await assertEntityAccess(tx, workspaceId, entityId, caller, action, IN_WRITE);
  const [entity] = await tx.select({archivedAt: legalEntities.archivedAt}).from(legalEntities).where(eq(legalEntities.id, entityId)).for('share');
  if (entity?.archivedAt) {
    throw new ValidationError('This legal entity is archived: its records can no longer be changed');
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

/** The provider is one of this entity's ([97]). */
async function assertProvider(tx: AppDatabase, workspaceId: string, entityId: string, providerId: string): Promise<void> {
  const [found] = await tx
    .select({id: cimaProviders.id})
    .from(cimaProviders)
    .where(and(eq(cimaProviders.workspaceId, workspaceId), eq(cimaProviders.entityId, entityId), eq(cimaProviders.id, providerId)));
  if (!found) {
    throw new ValidationError("The provider must be one of this legal entity's providers");
  }
}

/** New links are open arrangements with the agreement's own provider; one already linked is kept, whatever its status. */
async function assertArrangements(tx: AppDatabase, workspaceId: string, entityId: string, providerId: string, ids: string[], kept: string[] = []): Promise<void> {
  const added = ids.filter((id) => !kept.includes(id));
  if (added.length === 0) {
    return;
  }
  const found = await tx
    .select({id: cimaArrangements.id, status: cimaArrangements.status})
    .from(cimaArrangements)
    .where(and(eq(cimaArrangements.workspaceId, workspaceId), eq(cimaArrangements.entityId, entityId), eq(cimaArrangements.providerId, providerId), inArray(cimaArrangements.id, added)))
    .for('share');
  if (found.length !== added.length || found.some((row) => row.status === ARRANGEMENT_STATUS.terminated)) {
    throw new ValidationError("Arrangements must be open arrangements with the agreement's provider");
  }
}

async function insertLinks(tx: AppDatabase, workspaceId: string, entityId: string, agreementId: string, arrangementIds: string[], now: Date): Promise<void> {
  if (arrangementIds.length > 0) {
    await tx.insert(cimaAgreementArrangements).values(arrangementIds.map((arrangementId) => ({id: newId(), workspaceId, entityId, agreementId, arrangementId, createdAt: now})));
  }
}

/** A version with a pending clause checklist: nothing in it is a pass until a person reads the contract. */
async function insertVersion(tx: AppDatabase, workspaceId: string, entityId: string, agreementId: string, terms: Terms, actor: Actor, now: Date): Promise<void> {
  const versionId = newId();
  await tx.insert(cimaAgreementVersions).values({id: versionId, workspaceId, entityId, agreementId, ...terms, createdBy: actor.name, createdByUserId: actor.userId ?? null, createdAt: now});
  await tx.insert(cimaAgreementClauses).values(CONTRACT_CLAUSES.map((clause) => ({id: newId(), workspaceId, entityId, versionId, clause, createdAt: now, updatedAt: now})));
}

/** The entity's reminder offsets, largest first; the notice alerts' default when it has set none. */
export async function contractReminders(db: AppDatabase, workspaceId: string, entityId: string): Promise<ContractReminders> {
  const rows = await db
    .select({offsetDays: cimaContractReminderOffsets.offsetDays})
    .from(cimaContractReminderOffsets)
    .where(and(eq(cimaContractReminderOffsets.workspaceId, workspaceId), eq(cimaContractReminderOffsets.entityId, entityId)))
    .orderBy(desc(cimaContractReminderOffsets.offsetDays));
  return rows.length === 0 ? {offsetDays: [...NOTICE_ALERT_OFFSET_DAYS], isDefault: true} : {offsetDays: rows.map((row) => row.offsetDays), isDefault: false};
}

const isRemoved = (email: string | null) => email?.endsWith(`@${REMOVED_EMAIL_DOMAIN}`) ?? false;
const ownerRef = (id: string | null, name: string | null) => (id && name !== null ? {id, name} : null);

/** What an agreement is missing (T04, AC1, AC4). A gap is shown, never filled with a default. */
export function agreementGaps(agreement: {
  arrangements: unknown[];
  current: Pick<AgreementVersionView, 'startsOn' | 'endsOn' | 'renewalType' | 'noticePeriodDays' | 'noticeDeadline' | 'currency' | 'annualCostCents' | 'clauses'>;
  isOwnerMissing: boolean;
  /** The end date's day is over in the entity's time zone. */
  isEndDatePassed: boolean;
  obligations: (ObligationView & {isOwnerMissing: boolean})[];
}): AgreementGap[] {
  const open = agreement.obligations.filter((obligation) => obligation.status === OBLIGATION_STATUS.open);
  const {current} = agreement;
  const gaps: [boolean, AgreementGap][] = [
    [agreement.arrangements.length === 0, AGREEMENT_GAP.noArrangement],
    [current.endsOn === null, AGREEMENT_GAP.endDateUnknown],
    [current.renewalType === null, AGREEMENT_GAP.renewalTypeUnknown],
    [current.noticePeriodDays === null, AGREEMENT_GAP.noticePeriodUnknown],
    [current.currency === null || current.annualCostCents === null, AGREEMENT_GAP.costUnknown],
    [agreement.isOwnerMissing, AGREEMENT_GAP.ownerMissing],
    [current.clauses.some((clause) => clause.gap !== null), AGREEMENT_GAP.clausesOpen],
    [open.some((obligation) => obligation.isOverdue), AGREEMENT_GAP.obligationOverdue],
    [open.some((obligation) => obligation.isOwnerMissing), AGREEMENT_GAP.obligationOwnerMissing],
    [current.noticeDeadline !== null && current.startsOn !== null && current.noticeDeadline < current.startsOn, AGREEMENT_GAP.noticeBeforeStart],
    [current.renewalType === RENEWAL_TYPE.automatic && agreement.isEndDatePassed, AGREEMENT_GAP.renewalDatePassed],
  ];
  return gaps.filter(([isMissing]) => isMissing).map(([, gap]) => gap);
}

/** The agreements of an entity (or the one named), each with every version, newest first. */
async function agreementRecords(db: AppDatabase, workspaceId: string, entityId: string, now: Date, agreementId?: string): Promise<(AgreementView & {versions: AgreementVersionView[]})[]> {
  const scope = and(eq(cimaAgreements.workspaceId, workspaceId), eq(cimaAgreements.entityId, entityId), agreementId ? eq(cimaAgreements.id, agreementId) : undefined);
  const rows = await db
    .select({agreement: cimaAgreements, providerName: cimaProviders.legalName, ownerName: people.name, ownerEmail: people.email})
    .from(cimaAgreements)
    .innerJoin(cimaProviders, eq(cimaProviders.id, cimaAgreements.providerId))
    .leftJoin(people, eq(people.id, cimaAgreements.ownerId))
    .where(scope)
    .orderBy(asc(cimaProviders.legalName), asc(cimaAgreements.title), asc(cimaAgreements.id));
  const ids = rows.map(({agreement}) => agreement.id);
  if (ids.length === 0) {
    return [];
  }
  const [[entity], reminders, versions, links, obligations] = await Promise.all([
    db.select({timeZone: legalEntities.timeZone}).from(legalEntities).where(eq(legalEntities.id, entityId)),
    contractReminders(db, workspaceId, entityId),
    db.select().from(cimaAgreementVersions).where(inArray(cimaAgreementVersions.agreementId, ids)).orderBy(asc(cimaAgreementVersions.seq)),
    db
      .select({agreementId: cimaAgreementArrangements.agreementId, id: cimaArrangements.id, service: cimaArrangements.service, status: cimaArrangements.status})
      .from(cimaAgreementArrangements)
      .innerJoin(cimaArrangements, eq(cimaArrangements.id, cimaAgreementArrangements.arrangementId))
      .where(inArray(cimaAgreementArrangements.agreementId, ids))
      .orderBy(asc(cimaArrangements.service), asc(cimaArrangements.id)),
    db
      .select({obligation: cimaAgreementObligations, ownerName: people.name, ownerEmail: people.email})
      .from(cimaAgreementObligations)
      .leftJoin(people, eq(people.id, cimaAgreementObligations.ownerId))
      .where(inArray(cimaAgreementObligations.agreementId, ids))
      .orderBy(asc(cimaAgreementObligations.dueOn), asc(cimaAgreementObligations.id)),
  ]);
  const clauses = await db
    .select()
    .from(cimaAgreementClauses)
    .where(inArray(cimaAgreementClauses.versionId, versions.map((version) => version.id)));
  const timeZone = entity.timeZone;
  const versionView = (row: (typeof versions)[number], number: number): AgreementVersionView => ({
    id: row.id,
    number,
    reference: row.reference,
    startsOn: row.startsOn,
    endsOn: row.endsOn,
    renewalType: row.renewalType,
    noticePeriodDays: row.noticePeriodDays,
    currency: row.currency,
    annualCostCents: row.annualCostCents,
    noticeDeadline: noticeDeadlineOf(row),
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    clauses: clauses
      .filter((clause) => clause.versionId === row.id)
      .sort((a, b) => CONTRACT_CLAUSES.indexOf(a.clause) - CONTRACT_CLAUSES.indexOf(b.clause))
      .map(clauseView),
  });
  return rows.map(({agreement, providerName, ownerName, ownerEmail}) => {
    const own = versions.filter((version) => version.agreementId === agreement.id).map((row, index) => versionView(row, index + 1));
    const current = own[own.length - 1];
    const owned = obligations
      .filter(({obligation}) => obligation.agreementId === agreement.id)
      .map(({obligation, ownerName: name, ownerEmail: email}) => ({
        id: obligation.id,
        description: obligation.description,
        owner: ownerRef(obligation.ownerId, name),
        dueOn: obligation.dueOn,
        status: obligation.status,
        metOn: obligation.metOn,
        isOverdue: obligation.status === OBLIGATION_STATUS.open && isDeadlinePassed(obligation.dueOn, timeZone, now),
        isOwnerMissing: obligation.ownerId === null || isRemoved(email),
      }));
    const arrangements = links.filter((link) => link.agreementId === agreement.id).map(({id, service, status}) => ({id, service, status}));
    const noticeDeadline = current.noticeDeadline;
    return {
      id: agreement.id,
      providerId: agreement.providerId,
      providerName,
      title: agreement.title,
      owner: ownerRef(agreement.ownerId, ownerName),
      arrangements,
      current,
      versionCount: own.length,
      noticeDeadline,
      isNoticeDeadlinePassed: noticeDeadline !== null && isDeadlinePassed(noticeDeadline, timeZone, now),
      reminders: remindersFor(noticeDeadline, reminders.offsetDays),
      obligations: owned.map(({id, description, owner, dueOn, status, metOn, isOverdue}) => ({id, description, owner, dueOn, status, metOn, isOverdue})),
      gaps: agreementGaps({
        arrangements,
        current,
        isOwnerMissing: agreement.ownerId === null || isRemoved(ownerEmail),
        isEndDatePassed: current.endsOn !== null && isDeadlinePassed(current.endsOn, timeZone, now),
        obligations: owned,
      }),
      createdAt: agreement.createdAt,
      updatedAt: agreement.updatedAt,
      versions: [...own].reverse(),
    };
  });
}

/** The Contracts tab: every agreement of the entity, soonest notice deadline first, and its reminder offsets. Callers check access first. */
export async function contractRegister(db: AppDatabase, workspaceId: string, entityId: string, now = new Date()): Promise<ContractRegister> {
  const records = await agreementRecords(db, workspaceId, entityId, now);
  const byDeadline = (a: AgreementView, b: AgreementView) => Number(a.noticeDeadline === null) - Number(b.noticeDeadline === null) || (a.noticeDeadline ?? '').localeCompare(b.noticeDeadline ?? '');
  const agreements = records.map(({versions, ...agreement}) => (void versions, agreement)).sort(byDeadline);
  return {agreements, reminders: await contractReminders(db, workspaceId, entityId)};
}

/** The agreement's entity; a 404 when unknown, or when it is not the entity in the path. */
async function agreementEntity(db: AppDatabase, workspaceId: string, agreementId: string, entityId?: string): Promise<string> {
  const [row] = isUuid(agreementId)
    ? await db
        .select({entityId: cimaAgreements.entityId})
        .from(cimaAgreements)
        .where(and(eq(cimaAgreements.workspaceId, workspaceId), eq(cimaAgreements.id, agreementId), entityId ? eq(cimaAgreements.entityId, entityId) : undefined))
    : [];
  if (!row) {
    throw new NotFoundError(AGREEMENT_NOT_FOUND);
  }
  return row.entityId;
}

/** One agreement with every version (newest first) and its history, newest change first. Callers check access first. */
export async function getAgreement(db: AppDatabase, workspaceId: string, agreementId: string, entityId?: string, now = new Date()): Promise<AgreementDetail> {
  const ownEntityId = await agreementEntity(db, workspaceId, agreementId, entityId);
  const [agreement] = await agreementRecords(db, workspaceId, ownEntityId, now, agreementId);
  const clauseIds = agreement.versions.flatMap((version) => version.clauses.map((clause) => clause.id));
  const obligationIds = agreement.obligations.map((obligation) => obligation.id);
  const events = await db
    .select({
      id: auditEvents.id,
      occurredAt: auditEvents.occurredAt,
      actor: auditEvents.actor,
      action: auditEvents.action,
      subjectKind: auditEvents.subjectKind,
      subjectId: auditEvents.subjectId,
      note: auditEvents.note,
      fromValue: auditEvents.fromValue,
      toValue: auditEvents.toValue,
    })
    .from(auditEvents)
    .where(
      and(
        eq(auditEvents.workspaceId, workspaceId),
        inArray(auditEvents.subjectId, [agreement.id, ...clauseIds, ...obligationIds]),
        inArray(auditEvents.subjectKind, [AUDIT_SUBJECT.cimaAgreement, AUDIT_SUBJECT.agreementClause, AUDIT_SUBJECT.agreementObligation]),
      ),
    )
    .orderBy(desc(auditEvents.seq));
  const history = events.map(({subjectKind, subjectId, ...event}) => ({
    ...event,
    action: event.action as AuditAction,
    clauseId: subjectKind === AUDIT_SUBJECT.agreementClause ? subjectId : null,
    obligationId: subjectKind === AUDIT_SUBJECT.agreementObligation ? subjectId : null,
  }));
  return {...agreement, history};
}

/** AC1: a contributor, the compliance owner or a tenant admin records an agreement with a provider and its first version. */
export async function createAgreement(db: AppDatabase, workspaceId: string, entityId: string, input: AgreementInput, actor: Actor, caller: EntityCaller, now = new Date()): Promise<AgreementDetail> {
  const providerId = typeof input.providerId === 'string' && isUuid(input.providerId) ? input.providerId.toLowerCase() : null;
  if (!providerId) {
    throw new ValidationError('providerId must name one of the entity’s providers');
  }
  const title = requiredLine(input.title, 'title', AGREEMENT_TITLE_MAX_LENGTH);
  const ownerId = personId(input.ownerId, 'Accountable owner');
  const arrangementIds = idList(input.arrangementIds, 'arrangementIds', AGREEMENT_ARRANGEMENTS_MAX);
  const terms = newTerms(input);
  const id = newId();
  await db.transaction(async (tx) => {
    await assertOpenEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    await assertProvider(tx, workspaceId, entityId, providerId);
    await assertOwner(tx, workspaceId, ownerId);
    await assertArrangements(tx, workspaceId, entityId, providerId, arrangementIds);
    await tx.insert(cimaAgreements).values({id, workspaceId, entityId, providerId, title, ownerId, createdAt: now, updatedAt: now});
    await insertLinks(tx, workspaceId, entityId, id, arrangementIds, now);
    await insertVersion(tx, workspaceId, entityId, id, terms, actor, now);
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.agreementAdded, subjectKind: AUDIT_SUBJECT.cimaAgreement, subjectId: id, toValue: providerId}, actor, now);
  });
  return getAgreement(db, workspaceId, id, entityId, now);
}

/** The agreement as stored, locked for the change, with its linked arrangements. */
async function lockedAgreement(tx: AppDatabase, agreementId: string) {
  const [row] = await tx.select().from(cimaAgreements).where(eq(cimaAgreements.id, agreementId)).for('no key update');
  const links = await tx.select({id: cimaAgreementArrangements.arrangementId}).from(cimaAgreementArrangements).where(eq(cimaAgreementArrangements.agreementId, agreementId));
  return {...row, arrangementIds: links.map((link) => link.id).sort()};
}

/**
 * AC1: only the fields sent change: the title, the accountable owner, the arrangements covered (the whole list). Each
 * change is in the history. An owner who has since left is kept when sent back; a new one must be active.
 */
export async function updateAgreement(db: AppDatabase, workspaceId: string, entityId: string, agreementId: string, input: AgreementInput, actor: Actor, caller: EntityCaller, now = new Date()): Promise<AgreementDetail> {
  await agreementEntity(db, workspaceId, agreementId, entityId);
  await db.transaction(async (tx) => {
    await assertOpenEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    const before = await lockedAgreement(tx, agreementId);
    const after = {
      title: input.title === undefined ? before.title : requiredLine(input.title, 'title', AGREEMENT_TITLE_MAX_LENGTH),
      ownerId: input.ownerId === undefined ? before.ownerId : personId(input.ownerId, 'Accountable owner'),
      arrangementIds: input.arrangementIds === undefined ? before.arrangementIds : idList(input.arrangementIds, 'arrangementIds', AGREEMENT_ARRANGEMENTS_MAX),
    };
    const changed = AGREEMENT_FIELDS.filter((field) => !sameValue(before[field], after[field]));
    if (changed.length === 0) {
      return;
    }
    if (after.ownerId !== before.ownerId) {
      await assertOwner(tx, workspaceId, after.ownerId);
    }
    if (changed.includes('arrangementIds')) {
      await assertArrangements(tx, workspaceId, entityId, before.providerId, after.arrangementIds, before.arrangementIds);
      await tx.delete(cimaAgreementArrangements).where(eq(cimaAgreementArrangements.agreementId, agreementId));
      await insertLinks(tx, workspaceId, entityId, agreementId, after.arrangementIds, now);
    }
    await tx.update(cimaAgreements).set({title: after.title, ownerId: after.ownerId, updatedAt: now}).where(eq(cimaAgreements.id, agreementId));
    await recordChanges(tx, workspaceId, {action: AUDIT_ACTION.agreementChanged, subjectKind: AUDIT_SUBJECT.cimaAgreement, subjectId: agreementId}, {changed, before, after}, actor, now);
  });
  return getAgreement(db, workspaceId, agreementId, entityId, now);
}

async function currentVersion(tx: AppDatabase, agreementId: string) {
  const [row] = await tx.select().from(cimaAgreementVersions).where(eq(cimaAgreementVersions.agreementId, agreementId)).orderBy(desc(cimaAgreementVersions.seq)).limit(1);
  return row;
}

/**
 * T04: a new version of the terms (an amendment or a renewal). Fields left out keep the current version's values. Its
 * clause checklist starts pending: the earlier version and its review stay as they were. The history names the version
 * and each term that changed, from what to what.
 */
export async function addAgreementVersion(db: AppDatabase, workspaceId: string, entityId: string, agreementId: string, input: TermsInput, actor: Actor, caller: EntityCaller, now = new Date()): Promise<AgreementDetail> {
  await agreementEntity(db, workspaceId, agreementId, entityId);
  await db.transaction(async (tx) => {
    await assertOpenEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    await tx.select({id: cimaAgreements.id}).from(cimaAgreements).where(eq(cimaAgreements.id, agreementId)).for('no key update');
    const before = (await currentVersion(tx, agreementId)) ?? NO_TERMS;
    const after = newTerms({...before, ...input});
    await insertVersion(tx, workspaceId, entityId, agreementId, after, actor, now);
    const versions = await tx.select({id: cimaAgreementVersions.id}).from(cimaAgreementVersions).where(eq(cimaAgreementVersions.agreementId, agreementId));
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.agreementVersionAdded, subjectKind: AUDIT_SUBJECT.cimaAgreement, subjectId: agreementId, toValue: String(versions.length)}, actor, now);
    const changed = TERM_FIELDS.filter((field) => !sameValue(before[field], after[field]));
    await recordChanges(tx, workspaceId, {action: AUDIT_ACTION.agreementChanged, subjectKind: AUDIT_SUBJECT.cimaAgreement, subjectId: agreementId}, {changed, before, after}, actor, now);
    await tx.update(cimaAgreements).set({updatedAt: now}).where(eq(cimaAgreements.id, agreementId));
  });
  return getAgreement(db, workspaceId, agreementId, entityId, now);
}

/** A clause of this entity, locked, with its agreement; a 404 when unknown here. Only the current version's clauses can change. */
async function lockedCurrentClause(tx: AppDatabase, workspaceId: string, entityId: string, clauseId: string): Promise<{row: ClauseRow; agreementId: string}> {
  const [found] = isUuid(clauseId)
    ? await tx
        .select({clause: cimaAgreementClauses, agreementId: cimaAgreementVersions.agreementId})
        .from(cimaAgreementClauses)
        .innerJoin(cimaAgreementVersions, eq(cimaAgreementVersions.id, cimaAgreementClauses.versionId))
        .where(and(eq(cimaAgreementClauses.workspaceId, workspaceId), eq(cimaAgreementClauses.entityId, entityId), eq(cimaAgreementClauses.id, clauseId)))
    : [];
  if (!found) {
    throw new NotFoundError(CLAUSE_NOT_FOUND);
  }
  await tx.select({id: cimaAgreements.id}).from(cimaAgreements).where(eq(cimaAgreements.id, found.agreementId)).for('no key update');
  const current = await currentVersion(tx, found.agreementId);
  if (current.id !== found.clause.versionId) {
    throw new ValidationError('This clause belongs to an earlier version: its review is kept as it was. Record the clause on the current version');
  }
  const [row] = await tx.select().from(cimaAgreementClauses).where(eq(cimaAgreementClauses.id, clauseId)).for('no key update');
  return {row, agreementId: found.agreementId};
}

/** The agreement a clause belongs to, for answering with it; a 404 when unknown here. */
async function clauseAgreement(db: AppDatabase, workspaceId: string, entityId: string, clauseId: string): Promise<string> {
  const [found] = isUuid(clauseId)
    ? await db
        .select({agreementId: cimaAgreementVersions.agreementId})
        .from(cimaAgreementClauses)
        .innerJoin(cimaAgreementVersions, eq(cimaAgreementVersions.id, cimaAgreementClauses.versionId))
        .where(and(eq(cimaAgreementClauses.workspaceId, workspaceId), eq(cimaAgreementClauses.entityId, entityId), eq(cimaAgreementClauses.id, clauseId)))
    : [];
  if (!found) {
    throw new NotFoundError(CLAUSE_NOT_FOUND);
  }
  return found.agreementId;
}

/**
 * AC2, T04: a signed-in person records a clause of the current version: its status, page reference, evidence and who
 * read it (`source`). Only the fields sent change. A clause an AI read stays the AI's reading, not verified, until a
 * person approves it or records their own reading, which takes its status chosen afresh (`status` sent with
 * `source: "person"`): changing its page or evidence alone keeps it the AI's. Recording it again replaces the earlier
 * reading and any approval.
 */
export async function recordClause(
  db: AppDatabase,
  workspaceId: string,
  entityId: string,
  clauseId: string,
  input: {status?: unknown; pageReference?: unknown; evidence?: unknown; source?: unknown},
  actor: Actor,
  caller: EntityCaller,
  now = new Date(),
): Promise<AgreementDetail> {
  if (!actor.userId) {
    throw new ForbiddenError('Only a person signed in to App Register can record a clause, not an API key or an AI agent');
  }
  const agreementId = await clauseAgreement(db, workspaceId, entityId, clauseId);
  await db.transaction(async (tx) => {
    await assertOpenEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    const {row: before} = await lockedCurrentClause(tx, workspaceId, entityId, clauseId);
    const isAiReading = before.source === CLAUSE_SOURCE.ai;
    const source = input.source === undefined ? (isAiReading ? CLAUSE_SOURCE.ai : CLAUSE_SOURCE.person) : (nullOrOneOf(input.source, CLAUSE_SOURCES, 'Source') ?? CLAUSE_SOURCE.person);
    if (isAiReading && source === CLAUSE_SOURCE.person && input.status === undefined) {
      throw new ValidationError("An AI read this clause: to record your own reading, choose its status yourself. Otherwise a person approves the AI's reading");
    }
    const after = {
      status: input.status === undefined ? before.status : (nullOrOneOf(input.status, CLAUSE_STATUSES, 'Status') ?? CLAUSE_STATUS.pending),
      source,
      pageReference: input.pageReference === undefined ? before.pageReference : optionalLine(input.pageReference, 'page reference', AGREEMENT_TITLE_MAX_LENGTH),
      evidence: input.evidence === undefined ? before.evidence : optionalNote(input.evidence, 'evidence'),
    };
    const changed = CLAUSE_FIELDS.filter((field) => !sameValue(before[field], after[field]));
    if (changed.length === 0) {
      return;
    }
    await tx
      .update(cimaAgreementClauses)
      .set({...after, recordedBy: actor.name, recordedByUserId: actor.userId ?? null, recordedAt: now, approvedBy: null, approvedByUserId: null, approvedAt: null, updatedAt: now})
      .where(eq(cimaAgreementClauses.id, clauseId));
    await recordChanges(tx, workspaceId, {action: AUDIT_ACTION.clauseRecorded, subjectKind: AUDIT_SUBJECT.agreementClause, subjectId: clauseId}, {changed, before, after}, actor, now);
    await tx.update(cimaAgreements).set({updatedAt: now}).where(eq(cimaAgreements.id, agreementId));
  });
  return getAgreement(db, workspaceId, agreementId, entityId, now);
}

/**
 * T04: a compliance owner or an independent reviewer (or an Admin), signed in, approves a clause that is not verified
 * yet: an AI's reading, audit and regulator access marked not applicable, or one recorded without a signed-in person.
 * Never the person who recorded it: no reading approves itself. Approving it again is refused.
 */
export async function approveClause(db: AppDatabase, workspaceId: string, entityId: string, clauseId: string, actor: Actor, caller: EntityCaller, now = new Date()): Promise<AgreementDetail> {
  if (!actor.userId) {
    throw new ForbiddenError('Only a person signed in to App Register can approve a clause, not an API key or an AI agent');
  }
  const agreementId = await clauseAgreement(db, workspaceId, entityId, clauseId);
  await db.transaction(async (tx) => {
    await assertOpenEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.approve);
    const {row} = await lockedCurrentClause(tx, workspaceId, entityId, clauseId);
    if (row.status === CLAUSE_STATUS.pending) {
      throw new ValidationError('This clause has not been recorded yet: there is nothing to approve');
    }
    if (isVerifiedClause(row)) {
      throw new ValidationError('This clause is already verified by a person: there is nothing to approve');
    }
    if (row.recordedByUserId === actor.userId) {
      throw new ForbiddenError('You recorded this clause: someone else must approve it');
    }
    await tx.update(cimaAgreementClauses).set({approvedBy: actor.name, approvedByUserId: actor.userId, approvedAt: now, updatedAt: now}).where(eq(cimaAgreementClauses.id, clauseId));
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.clauseApproved, subjectKind: AUDIT_SUBJECT.agreementClause, subjectId: clauseId, toValue: row.status}, actor, now);
  });
  return getAgreement(db, workspaceId, agreementId, entityId, now);
}

/** AC4: an obligation of the agreement, with an owner (an active person) and a due date; both are required. */
export async function addObligation(
  db: AppDatabase,
  workspaceId: string,
  entityId: string,
  agreementId: string,
  input: {description?: unknown; ownerId?: unknown; dueOn?: unknown},
  actor: Actor,
  caller: EntityCaller,
  now = new Date(),
): Promise<AgreementDetail> {
  const description = optionalNote(input.description, 'description');
  const ownerId = personId(input.ownerId, 'Owner');
  const dueOn = contractDate(input.dueOn, 'due date');
  if (!description || !ownerId || !dueOn) {
    throw new ValidationError('An obligation needs a description, an owner and a due date');
  }
  await agreementEntity(db, workspaceId, agreementId, entityId);
  const id = newId();
  await db.transaction(async (tx) => {
    await assertOpenEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    await assertOwner(tx, workspaceId, ownerId);
    await tx.insert(cimaAgreementObligations).values({id, workspaceId, entityId, agreementId, description, ownerId, dueOn, createdAt: now, updatedAt: now});
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.obligationAdded, subjectKind: AUDIT_SUBJECT.agreementObligation, subjectId: id, toValue: dueOn}, actor, now);
  });
  return getAgreement(db, workspaceId, agreementId, entityId, now);
}

/**
 * AC4: changes an open obligation (only the fields sent), or records it met (`status: "met"`, on `metOn` or today in the
 * entity's time zone, never in the future). A met obligation is closed: every change, and meeting it again, is refused.
 * Moving an overdue obligation to a later date is an approval: it takes the approve role (the compliance owner or an
 * Admin, as only they also record), signed in. The history keeps the earlier and new due date.
 */
export async function updateObligation(
  db: AppDatabase,
  workspaceId: string,
  entityId: string,
  obligationId: string,
  input: {description?: unknown; ownerId?: unknown; dueOn?: unknown; status?: unknown; metOn?: unknown},
  actor: Actor,
  caller: EntityCaller,
  now = new Date(),
): Promise<AgreementDetail> {
  const [found] = isUuid(obligationId)
    ? await db
        .select({agreementId: cimaAgreementObligations.agreementId})
        .from(cimaAgreementObligations)
        .where(and(eq(cimaAgreementObligations.workspaceId, workspaceId), eq(cimaAgreementObligations.entityId, entityId), eq(cimaAgreementObligations.id, obligationId)))
    : [];
  if (!found) {
    throw new NotFoundError(OBLIGATION_NOT_FOUND);
  }
  const isMeeting = input.status !== undefined;
  if (isMeeting && input.status !== OBLIGATION_STATUS.met) {
    throw new ValidationError(`Status can only be set to ${OBLIGATION_STATUS.met}`);
  }
  await db.transaction(async (tx) => {
    await assertOpenEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    const [before] = await tx.select().from(cimaAgreementObligations).where(eq(cimaAgreementObligations.id, obligationId)).for('no key update');
    if (before.status === OBLIGATION_STATUS.met) {
      throw new ValidationError('This obligation is already met: it can no longer be changed');
    }
    // A field sent must have a value; one left out keeps its own, even an owner removed since ([41]).
    const sent = <T>(value: T | null, label: string): T => {
      if (value === null) {
        throw new ValidationError(`An obligation needs ${label}`);
      }
      return value;
    };
    const after = {
      description: input.description === undefined ? before.description : sent(optionalNote(input.description, 'description'), 'a description'),
      ownerId: input.ownerId === undefined ? before.ownerId : sent(personId(input.ownerId, 'Owner'), 'an owner'),
      dueOn: input.dueOn === undefined ? before.dueOn : sent(contractDate(input.dueOn, 'due date'), 'a due date'),
    };
    const changed = OBLIGATION_FIELDS.filter((field) => !sameValue(before[field], after[field]));
    if (after.ownerId !== before.ownerId) {
      await assertOwner(tx, workspaceId, after.ownerId);
    }
    const [entity] = await tx.select({timeZone: legalEntities.timeZone}).from(legalEntities).where(eq(legalEntities.id, entityId));
    if (after.dueOn > before.dueOn && isDeadlinePassed(before.dueOn, entity.timeZone, now)) {
      if (!actor.userId) {
        throw new ForbiddenError('Only a person signed in to App Register can move an overdue obligation later, not an API key or an AI agent');
      }
      await assertEntityAccess(tx, workspaceId, entityId, caller, ENTITY_ACTION.approve, IN_WRITE);
    }
    let metOn: string | null = null;
    if (isMeeting) {
      const today = todayIn(entity.timeZone, now);
      metOn = contractDate(input.metOn, 'date met') ?? today;
      if (metOn > today) {
        throw new ValidationError('The date met cannot be in the future');
      }
    }
    if (changed.length === 0 && !isMeeting) {
      return;
    }
    await tx
      .update(cimaAgreementObligations)
      .set({...after, ...(isMeeting ? {status: OBLIGATION_STATUS.met, metOn} : {}), updatedAt: now})
      .where(eq(cimaAgreementObligations.id, obligationId));
    await recordChanges(tx, workspaceId, {action: AUDIT_ACTION.obligationChanged, subjectKind: AUDIT_SUBJECT.agreementObligation, subjectId: obligationId}, {changed, before, after}, actor, now);
    if (isMeeting) {
      await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.obligationMet, subjectKind: AUDIT_SUBJECT.agreementObligation, subjectId: obligationId, fromValue: OBLIGATION_STATUS.open, toValue: metOn}, actor, now);
    }
  });
  return getAgreement(db, workspaceId, found.agreementId, entityId, now);
}

/**
 * AC4: the compliance owner or a tenant admin sets how many days before each notice deadline the entity's contract
 * reminders fall: 1 to CONTRACT_REMINDERS_MAX whole numbers of days, each from 1 to CONTRACT_REMINDER_MAX_DAYS. The
 * history keeps the earlier and new offsets.
 */
export async function setContractReminders(db: AppDatabase, workspaceId: string, entityId: string, input: {offsetDays?: unknown}, actor: Actor, caller: EntityCaller, now = new Date()): Promise<ContractReminders> {
  const offsets = input.offsetDays;
  if (
    !Array.isArray(offsets) ||
    offsets.length === 0 ||
    offsets.length > CONTRACT_REMINDERS_MAX ||
    offsets.some((days) => typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > CONTRACT_REMINDER_MAX_DAYS)
  ) {
    throw new ValidationError(`Reminders: 1 to ${CONTRACT_REMINDERS_MAX} whole numbers of days, each from 1 to ${CONTRACT_REMINDER_MAX_DAYS}`);
  }
  const after = [...new Set(offsets as number[])].sort((a, b) => b - a);
  await db.transaction(async (tx) => {
    await assertOpenEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.manage);
    const before = await contractReminders(tx, workspaceId, entityId);
    if (sameValue(before.offsetDays, after) && !before.isDefault) {
      return;
    }
    await tx.delete(cimaContractReminderOffsets).where(eq(cimaContractReminderOffsets.entityId, entityId));
    await tx.insert(cimaContractReminderOffsets).values(after.map((offsetDays) => ({id: newId(), workspaceId, entityId, offsetDays})));
    await recordEvent(
      tx,
      workspaceId,
      {action: AUDIT_ACTION.contractRemindersChanged, subjectKind: AUDIT_SUBJECT.legalEntity, subjectId: entityId, fromValue: historyValue(before.offsetDays), toValue: historyValue(after)},
      actor,
      now,
    );
  });
  return contractReminders(db, workspaceId, entityId);
}
