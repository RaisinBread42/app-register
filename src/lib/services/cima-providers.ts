import {and, asc, desc, eq, inArray, isNull} from 'drizzle-orm';
import {
  ARRANGEMENT_COUNTRIES_MAX,
  ARRANGEMENT_CRITICALITIES,
  ARRANGEMENT_GAP,
  ARRANGEMENT_OPEN_STATUSES,
  ARRANGEMENT_STATUS,
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  CSV_UNKNOWN,
  DUE_DILIGENCE_AREAS,
  DUE_DILIGENCE_REVIEW_FIELDS,
  DUE_DILIGENCE_STATUS,
  DUE_DILIGENCE_STATUSES,
  EXCEPTION_STATUS,
  ISO_COUNTRY_CODES,
  LOCATION_KIND,
  MATERIALITIES,
  MATERIALITY,
  PERSON_STATUS,
  PROVIDER_APPS_MAX,
  PROVIDER_CSV_COLUMNS,
  PROVIDER_NAME_MAX_LENGTH,
  PROVIDER_SUGGESTION_SOURCE,
  PROVIDER_TEXT_MAX_LENGTH,
  PROVIDER_URL_MAX_LENGTH,
  REMOVED_EMAIL_DOMAIN,
  type ArrangementCriticality,
  type ArrangementGap,
  type ArrangementStatus,
  type AuditAction,
  type DueDiligenceArea,
  type DueDiligenceResult,
  type DueDiligenceStatus,
  type ExceptionStatus,
  type Materiality,
  type ProviderSuggestionSource,
} from '@/lib/constants';
import {toCsv} from '@/lib/csv';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {
  appHosting,
  apps,
  auditEvents,
  cimaAgreementArrangements,
  cimaArrangementLocations,
  cimaArrangements,
  cimaDueDiligenceChecks,
  cimaDueDiligenceExceptions,
  cimaExceptionGaps,
  cimaProviderApps,
  cimaProviders,
  people,
} from '@/lib/db/schema';
import {todayIso} from '@/lib/notice-alerts';
import {actorColumns, type Actor} from './actor';
import {exitRecords, promptExitTasks, type ExitRecord} from './cima-continuity';
import {addMonthsIso, reviewMonthsFor, riskPolicyOf} from './cima-risks';
import {NotFoundError, ValidationError, isUniqueViolation} from './errors';
import {assertMayRecord, entityToday, type EntityCaller, type NamedRef} from './legal-entities';
import {atMost, optionalDate, optionalLine, optionalText, optionalWebUrl} from './validation';

/**
 * [97] CIMA providers and outsourcing arrangements (spec F03; R1 §6.5). One provider record per outside party and legal
 * entity, with the register's apps a person linked to it and its arrangements. An arrangement's materiality is a
 * decision with a rationale, and unknown until someone records it: it is a gap, never "not material". Every change is
 * an audit event: one per changed field with its earlier and new value (a person by id, never by name), and one naming
 * the free-text notes that changed, without their text. Terminating an
 * arrangement keeps it and its history and asks for exit and data-return evidence. Every write checks the caller's
 * entity role again inside its own transaction (`assertMayRecord`, `record`), and an archived entity is read-only.
 * [99] A new arrangement is proposed; it becomes active only once its due diligence is reviewed and current, or an
 * approved exception is in force (review before approval).
 */

export type ArrangementView = {
  id: string;
  providerId: string;
  providerName: string;
  service: string;
  isNonIt: boolean;
  hasCyberExposure: boolean | null;
  materiality: Materiality | null;
  materialityRationale: string | null;
  criticality: ArrangementCriticality | null;
  /** From People, by name only. */
  owner: NamedRef | null;
  serviceCountries: string[];
  dataLocations: string[];
  subcontractors: string | null;
  startOn: string | null;
  endOn: string | null;
  status: ArrangementStatus;
  dueDiligenceStatus: DueDiligenceStatus | null;
  dueDiligenceOn: string | null;
  nextReviewOn: string | null;
  exitPlan: string | null;
  recoveryCommitments: string | null;
  contractUrl: string | null;
  terminatedOn: string | null;
  exitEvidence: string | null;
  dataReturnEvidence: string | null;
  gaps: ArrangementGap[];
  /** [99] The gaps an exception in force was approved to cover. They stay in `gaps`: an exception never erases a gap. */
  exceptedGaps: ArrangementGap[];
  /** [99] What due diligence found, one entry per area recorded; an area not listed is unknown. */
  dueDiligenceChecks: DueDiligenceCheckView[];
  /** [99] Exceptions to the due diligence review, newest first. */
  dueDiligenceExceptions: DueDiligenceExceptionView[];
  createdAt: Date;
  updatedAt: Date;
};

/** [99] One due diligence area of an arrangement, as recorded. */
export type DueDiligenceCheckView = {area: DueDiligenceArea; result: DueDiligenceResult; notes: string | null; checkedOn: string};

/** [99] An exception to the due diligence review: who asked, who else approved it, and until when it covers the gap. */
export type DueDiligenceExceptionView = {
  id: string;
  reason: string;
  expiresOn: string;
  status: ExceptionStatus;
  requestedByUserId: string | null;
  requestedByName: string;
  requestedAt: Date;
  approvedByName: string | null;
  approvedAt: Date | null;
  /** The gaps open when it was approved: the only ones it covers. Empty until approved. */
  coveredGaps: ArrangementGap[];
};

export type ProviderView = {
  id: string;
  legalName: string;
  services: string | null;
  isAffiliate: boolean;
  apps: NamedRef[];
  arrangements: ArrangementView[];
  createdAt: Date;
  updatedAt: Date;
};

/** One change in a provider's history: what was done, by whom, and for a field that is not a free-text note, from what to what. */
export type ProviderHistoryEvent = {
  id: string;
  occurredAt: Date;
  actor: string;
  action: AuditAction;
  arrangementId: string | null;
  /** The field changed, or the notes changed (names only). */
  note: string | null;
  fromValue: string | null;
  toValue: string | null;
};

export type ProviderDetail = ProviderView & {history: ProviderHistoryEvent[]};

export type ProviderConcentration = {
  byProvider: {provider: NamedRef; arrangements: number; material: number; unknownMateriality: number; apps: NamedRef[]}[];
  /** `countryCode` null: open arrangements with no country recorded ("Unknown location"). */
  byJurisdiction: {countryCode: string | null; providers: NamedRef[]; arrangements: number; material: number}[];
};

/** AC4: a supplier or hosting provider named in the register, with the apps that name it, for a person to confirm. */
export type ProviderSuggestion = {name: string; sources: ProviderSuggestionSource[]; providerId: string | null; apps: NamedRef[]};

export type ProviderRegister = {providers: ProviderView[]; concentration: ProviderConcentration; suggestions: ProviderSuggestion[]};

const PROVIDER_NOT_FOUND = 'Provider not found';
const ARRANGEMENT_NOT_FOUND = 'Arrangement not found';
/** [99] One source of truth: the due diligence status, its date and the next review come only from the checklist and its review. */
const REVIEW_FIELDS_REFUSED = 'Due diligence, its date and the next review are recorded through the due diligence checklist and its review, not changed here';
/** [99] Review before approval (spec F05): why an arrangement cannot become active yet. */
const ACTIVATION_REFUSED =
  'An arrangement becomes active only once its due diligence is reviewed and current, or an approved exception to the review is in force: keep it proposed until then. One recorded as not material needs neither';
const YES = 'yes';
const NO = 'no';

/** The arrangement fields a change can touch, by their API names, in the order the audit note lists them. */
const ARRANGEMENT_FIELDS = [
  'service',
  'isNonIt',
  'hasCyberExposure',
  'materiality',
  'materialityRationale',
  'criticality',
  'ownerId',
  'serviceCountries',
  'dataLocations',
  'subcontractors',
  'startOn',
  'endOn',
  'status',
  'dueDiligenceStatus',
  'dueDiligenceOn',
  'nextReviewOn',
  'exitPlan',
  'recoveryCommitments',
  'contractUrl',
  'exitEvidence',
  'dataReturnEvidence',
] as const;
type ArrangementField = (typeof ARRANGEMENT_FIELDS)[number];
/** Free-text notes: a change names them, never their text. Every other field keeps its earlier and new value. */
const ARRANGEMENT_NOTES: readonly ArrangementField[] = ['materialityRationale', 'subcontractors', 'exitPlan', 'recoveryCommitments', 'exitEvidence', 'dataReturnEvidence'];
type Arrangement = {
  service: string;
  isNonIt: boolean;
  hasCyberExposure: boolean | null;
  materiality: Materiality | null;
  materialityRationale: string | null;
  criticality: ArrangementCriticality | null;
  ownerId: string | null;
  serviceCountries: string[];
  dataLocations: string[];
  subcontractors: string | null;
  startOn: string | null;
  endOn: string | null;
  status: ArrangementStatus;
  dueDiligenceStatus: DueDiligenceStatus | null;
  dueDiligenceOn: string | null;
  nextReviewOn: string | null;
  exitPlan: string | null;
  recoveryCommitments: string | null;
  contractUrl: string | null;
  exitEvidence: string | null;
  dataReturnEvidence: string | null;
};
type ArrangementInput = {[field in ArrangementField]?: unknown};

const PROVIDER_FIELDS = ['legalName', 'services', 'isAffiliate'] as const;
const PROVIDER_NOTES: readonly (typeof PROVIDER_FIELDS)[number][] = ['services'];
type Provider = {legalName: string; services: string | null; isAffiliate: boolean};
type ProviderInput = {legalName?: unknown; services?: unknown; isAffiliate?: unknown; appIds?: unknown};

function requiredLine(value: unknown, label: string, max: number): string {
  const line = optionalLine(value, label, max);
  if (!line) {
    throw new ValidationError(`${label[0].toUpperCase()}${label.slice(1)} is required`);
  }
  return line;
}

/** Free text of several lines (an exit plan, evidence notes): trimmed, empty becomes null, at most the provider text limit. */
function optionalNote(value: unknown, label: string): string | null {
  const text = optionalText(value, label);
  return text === null ? null : atMost(text, PROVIDER_TEXT_MAX_LENGTH, label);
}

function booleanOr(value: unknown, fallback: boolean, label: string): boolean {
  if (value === undefined || value === null) {
    return fallback;
  }
  if (typeof value !== 'boolean') {
    throw new ValidationError(`${label} must be true or false`);
  }
  return value;
}

/** True, false, or null for unknown. */
function knownOrNull(value: unknown, label: string): boolean | null {
  return value === undefined || value === null ? null : booleanOr(value, false, label);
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

function personId(value: unknown): string | null {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (typeof value !== 'string' || !isUuid(value)) {
    throw new ValidationError('Accountable owner must be a person id');
  }
  return value.toLowerCase();
}

/** ISO 3166-1 alpha-2 codes of real countries (the list the pickers offer), upper case, each named once. */
function countryCodes(value: unknown, label: string): string[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value) || value.some((code) => typeof code !== 'string' || !ISO_COUNTRY_CODES.includes(code.trim().toUpperCase()))) {
    throw new ValidationError(`${label} must be a list of two-letter country codes, such as KY or US`);
  }
  const codes = [...new Set((value as string[]).map((code) => code.trim().toUpperCase()))].sort();
  if (codes.length > ARRANGEMENT_COUNTRIES_MAX) {
    throw new ValidationError(`${label} name at most ${ARRANGEMENT_COUNTRIES_MAX} countries`);
  }
  return codes;
}

function idList(value: unknown, label: string, max: number): string[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value) || value.some((id) => typeof id !== 'string' || !isUuid(id))) {
    throw new ValidationError(`${label} must be a list of ids`);
  }
  const ids = [...new Set((value as string[]).map((id) => id.toLowerCase()))];
  if (ids.length > max) {
    throw new ValidationError(`${label} name at most ${max} ids`);
  }
  return ids;
}

function newProvider(input: ProviderInput): Provider {
  return {
    legalName: requiredLine(input.legalName, 'legal name', PROVIDER_NAME_MAX_LENGTH),
    services: optionalNote(input.services, 'services'),
    isAffiliate: booleanOr(input.isAffiliate, false, 'isAffiliate'),
  };
}

/** An arrangement from `input`; a value left out is unknown (null), or proposed for the status. Terminated has its own route. */
function newArrangement(input: ArrangementInput): Arrangement {
  const arrangement: Arrangement = {
    service: requiredLine(input.service, 'service', PROVIDER_NAME_MAX_LENGTH),
    isNonIt: booleanOr(input.isNonIt, false, 'isNonIt'),
    hasCyberExposure: knownOrNull(input.hasCyberExposure, 'hasCyberExposure'),
    materiality: nullOrOneOf(input.materiality, MATERIALITIES, 'Materiality'),
    materialityRationale: optionalNote(input.materialityRationale, 'materiality rationale'),
    criticality: nullOrOneOf(input.criticality, ARRANGEMENT_CRITICALITIES, 'Criticality'),
    ownerId: personId(input.ownerId),
    serviceCountries: countryCodes(input.serviceCountries, 'Service countries'),
    dataLocations: countryCodes(input.dataLocations, 'Data locations'),
    subcontractors: optionalNote(input.subcontractors, 'subcontractors'),
    startOn: optionalDate(input.startOn, 'start date'),
    endOn: optionalDate(input.endOn, 'end date'),
    status: nullOrOneOf(input.status, ARRANGEMENT_OPEN_STATUSES, 'Status') ?? ARRANGEMENT_STATUS.proposed,
    dueDiligenceStatus: nullOrOneOf(input.dueDiligenceStatus, DUE_DILIGENCE_STATUSES, 'Due diligence'),
    dueDiligenceOn: optionalDate(input.dueDiligenceOn, 'due diligence date'),
    nextReviewOn: optionalDate(input.nextReviewOn, 'next review date'),
    exitPlan: optionalNote(input.exitPlan, 'exit plan'),
    recoveryCommitments: optionalNote(input.recoveryCommitments, 'recovery commitments'),
    contractUrl: optionalWebUrl(input.contractUrl, 'contract link', PROVIDER_URL_MAX_LENGTH),
    exitEvidence: optionalNote(input.exitEvidence, 'exit evidence'),
    dataReturnEvidence: optionalNote(input.dataReturnEvidence, 'data-return evidence'),
  };
  if (arrangement.startOn && arrangement.endOn && arrangement.endOn < arrangement.startOn) {
    throw new ValidationError('The end date must be on or after the start date');
  }
  return arrangement;
}

/** The arrangement's own columns: its countries live in a table of their own. */
function arrangementColumns({serviceCountries, dataLocations, ...columns}: Arrangement) {
  void serviceCountries;
  void dataLocations;
  return columns;
}

type DueDiligenceFacts = Pick<Arrangement, 'status' | 'materiality' | 'dueDiligenceStatus' | 'nextReviewOn'>;

/** [99] Unknown is a gap: due diligence is done only once reviewed with every area recorded and a next review set. */
const isDueDiligenceDone = (arrangement: DueDiligenceFacts, recordedAreas: number) =>
  arrangement.dueDiligenceStatus === DUE_DILIGENCE_STATUS.complete && recordedAreas === DUE_DILIGENCE_AREAS.length && arrangement.nextReviewOn !== null;

/**
 * [99] T05, AC4: an open material arrangement's due diligence is missing until done, and overdue once its next review
 * (the reassessment policy) has passed on `today`, the entity's day. These are the gaps an exception may cover.
 */
export function dueDiligenceGaps(arrangement: DueDiligenceFacts, recordedAreas: number, today: string): ArrangementGap[] {
  if (arrangement.status === ARRANGEMENT_STATUS.terminated || arrangement.materiality !== MATERIALITY.material) {
    return [];
  }
  if (!isDueDiligenceDone(arrangement, recordedAreas)) {
    return [ARRANGEMENT_GAP.dueDiligenceMissing];
  }
  return arrangement.nextReviewOn !== null && arrangement.nextReviewOn < today ? [ARRANGEMENT_GAP.dueDiligenceOverdue] : [];
}

/**
 * What an arrangement is missing (T03). Unknown materiality is a gap. An open material one needs a contract (its own
 * contract link, or [98] an agreement on Contracts that covers it: `hasAgreement`), due diligence done and current
 * (`recordedAreas` of the nine recorded), a criticality, its service countries and data locations, an exit plan and an
 * accountable owner (one whose personal data was removed counts as none). A terminated one
 * needs exit and data-return evidence: [104] its exit tasks decide each once it has tasks of that kind (`exit`), else the
 * free text recorded here. A gap is shown, never filled with a default.
 */
export function arrangementGaps(
  arrangement: Omit<Arrangement, 'service' | 'isNonIt' | 'hasCyberExposure'> & {hasAgreement: boolean},
  recordedAreas: number,
  isOwnerRemoved: boolean,
  today: string,
  exit?: ExitRecord,
): ArrangementGap[] {
  const isTerminated = arrangement.status === ARRANGEMENT_STATUS.terminated;
  const isExitEvidenced = exit?.hasExitSteps ? exit.isExitEvidenced : Boolean(arrangement.exitEvidence);
  const isDataEvidenced = exit?.hasDataDisposal ? exit.isDataEvidenced : Boolean(arrangement.dataReturnEvidence);
  const isOpenMaterial = !isTerminated && arrangement.materiality === MATERIALITY.material;
  const dueDiligence = dueDiligenceGaps(arrangement, recordedAreas, today);
  const gaps: [boolean, ArrangementGap][] = [
    [arrangement.materiality === null, ARRANGEMENT_GAP.materialityUnknown],
    [arrangement.materiality !== null && !arrangement.materialityRationale, ARRANGEMENT_GAP.rationaleMissing],
    [isOpenMaterial && !arrangement.contractUrl && !arrangement.hasAgreement, ARRANGEMENT_GAP.contractMissing],
    [dueDiligence.includes(ARRANGEMENT_GAP.dueDiligenceMissing), ARRANGEMENT_GAP.dueDiligenceMissing],
    [dueDiligence.includes(ARRANGEMENT_GAP.dueDiligenceOverdue), ARRANGEMENT_GAP.dueDiligenceOverdue],
    [isOpenMaterial && arrangement.criticality === null, ARRANGEMENT_GAP.criticalityUnknown],
    [isOpenMaterial && arrangement.serviceCountries.length === 0, ARRANGEMENT_GAP.serviceCountriesUnknown],
    [isOpenMaterial && arrangement.dataLocations.length === 0, ARRANGEMENT_GAP.dataLocationsUnknown],
    [isOpenMaterial && !arrangement.exitPlan, ARRANGEMENT_GAP.exitPlanMissing],
    [isOpenMaterial && (arrangement.ownerId === null || isOwnerRemoved), ARRANGEMENT_GAP.ownerMissing],
    [isTerminated && !isExitEvidenced, ARRANGEMENT_GAP.exitEvidenceMissing],
    [isTerminated && !isDataEvidenced, ARRANGEMENT_GAP.dataReturnEvidenceMissing],
  ];
  return gaps.filter(([isMissing]) => isMissing).map(([, gap]) => gap);
}

/** A field's value as the history keeps it: text, a list of codes separated by spaces, or null for none. */
function historyValue(value: unknown): string | null {
  if (value === null || value === undefined || (Array.isArray(value) && value.length === 0)) {
    return null;
  }
  return Array.isArray(value) ? value.join(' ') : String(value);
}

type SubjectKind = typeof AUDIT_SUBJECT.cimaProvider | typeof AUDIT_SUBJECT.cimaArrangement;

/** AC1: one event per changed field with its earlier and new value, and one naming the changed notes, without their text. */
async function recordChanges<F extends string>(
  tx: AppDatabase,
  workspaceId: string,
  event: {action: AuditAction; subjectKind: SubjectKind; subjectId: string},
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

/** An accountable owner being set is an active person of this workspace, locked until the write commits. */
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
    throw new ValidationError('The accountable owner must be an active person in this workspace');
  }
}

/** The apps being linked are active apps of this workspace, locked until the write commits. */
async function assertApps(tx: AppDatabase, workspaceId: string, appIds: string[]): Promise<void> {
  if (appIds.length === 0) {
    return;
  }
  const found = await tx
    .select({id: apps.id})
    .from(apps)
    .where(and(eq(apps.workspaceId, workspaceId), inArray(apps.id, appIds), isNull(apps.archivedAt)))
    .for('share');
  if (found.length !== appIds.length) {
    throw new ValidationError('Linked apps must be active applications in this workspace');
  }
}

/** Links apps to a provider, one audit event per new link; an app already linked is left as it is. */
async function insertAppLinks(tx: AppDatabase, workspaceId: string, entityId: string, providerId: string, appIds: string[], actor: Actor, now: Date): Promise<void> {
  if (appIds.length === 0) {
    return;
  }
  const linked = await tx
    .insert(cimaProviderApps)
    .values(appIds.map((appId) => ({id: newId(), workspaceId, entityId, providerId, appId, createdAt: now})))
    .onConflictDoNothing()
    .returning({appId: cimaProviderApps.appId});
  for (const {appId} of linked) {
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.providerAppLinked, subjectKind: AUDIT_SUBJECT.cimaProvider, subjectId: providerId, toValue: appId}, actor, now);
  }
}

async function insertLocations(tx: AppDatabase, workspaceId: string, entityId: string, arrangementId: string, arrangement: Arrangement): Promise<void> {
  const rows = [
    ...arrangement.serviceCountries.map((countryCode) => ({kind: LOCATION_KIND.service, countryCode})),
    ...arrangement.dataLocations.map((countryCode) => ({kind: LOCATION_KIND.data, countryCode})),
  ];
  if (rows.length > 0) {
    await tx.insert(cimaArrangementLocations).values(rows.map((row) => ({id: newId(), workspaceId, entityId, arrangementId, ...row})));
  }
}

function withNameTaken<T>(write: () => Promise<T>): Promise<T> {
  return write().catch((error: unknown) => {
    throw isUniqueViolation(error) ? new ValidationError('A provider with this legal name is already recorded for this entity: add to that one') : error;
  });
}

/**
 * [99] An exception's standing on `today`, the entity's day: pending until another person approves it, in force from
 * then through its expiry day there, expired after it, approved or not; ended once the review was marked done. Expired
 * or ended, it covers nothing: the gap is open again.
 */
export function exceptionStatus(exception: {expiresOn: string; approvedAt: Date | null; endedAt: Date | null}, today: string): ExceptionStatus {
  if (exception.endedAt) {
    return EXCEPTION_STATUS.ended;
  }
  if (exception.expiresOn < today) {
    return EXCEPTION_STATUS.expired;
  }
  return exception.approvedAt ? EXCEPTION_STATUS.inForce : EXCEPTION_STATUS.pending;
}

function exceptionView(row: typeof cimaDueDiligenceExceptions.$inferSelect, coveredGaps: ArrangementGap[], today: string): DueDiligenceExceptionView {
  const {id, reason, expiresOn, requestedByUserId, requestedByName, requestedAt, approvedByName, approvedAt} = row;
  return {id, reason, expiresOn, status: exceptionStatus(row, today), requestedByUserId, requestedByName, requestedAt, approvedByName, approvedAt, coveredGaps};
}

/** [99] The arrangement's areas of due diligence recorded so far, of the nine. */
export async function recordedAreaCount(db: AppDatabase, arrangementId: string): Promise<number> {
  return (await db.select({area: cimaDueDiligenceChecks.area}).from(cimaDueDiligenceChecks).where(eq(cimaDueDiligenceChecks.arrangementId, arrangementId))).length;
}

/** The providers of an entity (or the ones named), with their linked apps and arrangements, by name. */
async function providerViews(db: AppDatabase, workspaceId: string, entityId: string, providerId?: string): Promise<ProviderView[]> {
  const scope = and(eq(cimaProviders.workspaceId, workspaceId), eq(cimaProviders.entityId, entityId), providerId ? eq(cimaProviders.id, providerId) : undefined);
  const providers = await db.select().from(cimaProviders).where(scope).orderBy(asc(cimaProviders.legalName), asc(cimaProviders.id));
  const ids = providers.map((provider) => provider.id);
  if (ids.length === 0) {
    return [];
  }
  const [links, arrangements] = await Promise.all([
    db
      .select({providerId: cimaProviderApps.providerId, id: apps.id, name: apps.name})
      .from(cimaProviderApps)
      .innerJoin(apps, eq(apps.id, cimaProviderApps.appId))
      .where(and(eq(cimaProviderApps.workspaceId, workspaceId), inArray(cimaProviderApps.providerId, ids), isNull(apps.archivedAt)))
      .orderBy(asc(apps.name), asc(apps.id)),
    db
      .select({arrangement: cimaArrangements, ownerName: people.name, ownerEmail: people.email})
      .from(cimaArrangements)
      .leftJoin(people, eq(people.id, cimaArrangements.ownerId))
      .where(and(eq(cimaArrangements.workspaceId, workspaceId), inArray(cimaArrangements.providerId, ids)))
      .orderBy(asc(cimaArrangements.service), asc(cimaArrangements.id)),
  ]);
  const arrangementIds = arrangements.map(({arrangement}) => arrangement.id);
  const locations = arrangementIds.length
    ? await db.select().from(cimaArrangementLocations).where(inArray(cimaArrangementLocations.arrangementId, arrangementIds)).orderBy(asc(cimaArrangementLocations.countryCode))
    : [];
  const countriesOf = (arrangementId: string, kind: string) => locations.filter((row) => row.arrangementId === arrangementId && row.kind === kind).map((row) => row.countryCode);
  const [checks, exceptions, agreementLinks] = arrangementIds.length
    ? await Promise.all([
        db.select().from(cimaDueDiligenceChecks).where(inArray(cimaDueDiligenceChecks.arrangementId, arrangementIds)),
        db.select().from(cimaDueDiligenceExceptions).where(inArray(cimaDueDiligenceExceptions.arrangementId, arrangementIds)).orderBy(desc(cimaDueDiligenceExceptions.requestedAt), desc(cimaDueDiligenceExceptions.id)),
        db.select({arrangementId: cimaAgreementArrangements.arrangementId}).from(cimaAgreementArrangements).where(inArray(cimaAgreementArrangements.arrangementId, arrangementIds)),
      ])
    : [[], [], []];
  // [98] An agreement recorded on Contracts that covers the arrangement is its contract.
  const underAgreement = new Set(agreementLinks.map((link) => link.arrangementId));
  const exceptionIds = exceptions.map((exception) => exception.id);
  const coveredGaps = exceptionIds.length ? await db.select().from(cimaExceptionGaps).where(inArray(cimaExceptionGaps.exceptionId, exceptionIds)) : [];
  const coveredBy = (exceptionId: string) => coveredGaps.filter((row) => row.exceptionId === exceptionId).map((row) => row.gap);
  const today = await entityToday(db, workspaceId, entityId, new Date());
  const exits = await exitRecords(db, workspaceId, arrangementIds);
  const nameOf = new Map(providers.map((provider) => [provider.id, provider.legalName]));
  const views: ArrangementView[] = arrangements.map(({arrangement: row, ownerName, ownerEmail}) => {
    const serviceCountries = countriesOf(row.id, LOCATION_KIND.service);
    const dataLocations = countriesOf(row.id, LOCATION_KIND.data);
    const isOwnerRemoved = ownerEmail?.endsWith(`@${REMOVED_EMAIL_DOMAIN}`) ?? false;
    const arrangementChecks = checks.filter((check) => check.arrangementId === row.id);
    const gaps = arrangementGaps({...row, serviceCountries, dataLocations, hasAgreement: underAgreement.has(row.id)}, arrangementChecks.length, isOwnerRemoved, today, exits.get(row.id));
    const dueDiligenceExceptions = exceptions.filter((exception) => exception.arrangementId === row.id).map((exception) => exceptionView(exception, coveredBy(exception.id), today));
    // [99] An exception covers only the gaps it was approved for, and only while in force.
    const excepted = dueDiligenceExceptions.filter((exception) => exception.status === EXCEPTION_STATUS.inForce).flatMap((exception) => exception.coveredGaps);
    return {
    id: row.id,
    providerId: row.providerId,
    providerName: nameOf.get(row.providerId) ?? '',
    service: row.service,
    isNonIt: row.isNonIt,
    hasCyberExposure: row.hasCyberExposure,
    materiality: row.materiality,
    materialityRationale: row.materialityRationale,
    criticality: row.criticality,
    owner: row.ownerId && ownerName !== null ? {id: row.ownerId, name: ownerName} : null,
    serviceCountries,
    dataLocations,
    subcontractors: row.subcontractors,
    startOn: row.startOn,
    endOn: row.endOn,
    status: row.status,
    dueDiligenceStatus: row.dueDiligenceStatus,
    dueDiligenceOn: row.dueDiligenceOn,
    nextReviewOn: row.nextReviewOn,
    exitPlan: row.exitPlan,
    recoveryCommitments: row.recoveryCommitments,
    contractUrl: row.contractUrl,
    terminatedOn: row.terminatedOn,
    exitEvidence: row.exitEvidence,
    dataReturnEvidence: row.dataReturnEvidence,
    gaps,
    exceptedGaps: gaps.filter((gap) => excepted.includes(gap)),
    dueDiligenceChecks: arrangementChecks
      .sort((a, b) => DUE_DILIGENCE_AREAS.indexOf(a.area) - DUE_DILIGENCE_AREAS.indexOf(b.area))
      .map(({area, result, notes, checkedOn}) => ({area, result, notes, checkedOn})),
    dueDiligenceExceptions,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    };
  });
  return providers.map((provider) => ({
    id: provider.id,
    legalName: provider.legalName,
    services: provider.services,
    isAffiliate: provider.isAffiliate,
    apps: links.filter((link) => link.providerId === provider.id).map(({id, name}) => ({id, name})),
    arrangements: views.filter((arrangement) => arrangement.providerId === provider.id),
    createdAt: provider.createdAt,
    updatedAt: provider.updatedAt,
  }));
}

/** An arrangement that is not terminated: the registers, counts and reports list only these. */
export const isOpen = (arrangement: ArrangementView) => arrangement.status !== ARRANGEMENT_STATUS.terminated;

/**
 * AC3, T03: every provider with its open (not terminated) arrangements and the active apps that share it (none yet still
 * listed, last), and the open arrangements by jurisdiction: every country one runs from or keeps data in, and an
 * "unknown location" row (`countryCode` null) for those with no country recorded. The export counts the same set.
 */
export function concentrationOf(providers: ProviderView[]): ProviderConcentration {
  const byProvider = providers
    .map((provider) => {
      const open = provider.arrangements.filter(isOpen);
      return {
        provider: {id: provider.id, name: provider.legalName},
        arrangements: open.length,
        material: open.filter((arrangement) => arrangement.materiality === MATERIALITY.material).length,
        unknownMateriality: open.filter((arrangement) => arrangement.materiality === null).length,
        apps: provider.apps,
      };
    })
    .sort((a, b) => b.arrangements - a.arrangements || b.apps.length - a.apps.length || a.provider.name.localeCompare(b.provider.name));
  const countries = new Map<string | null, {providers: Map<string, NamedRef>; arrangements: number; material: number}>();
  for (const provider of providers) {
    for (const arrangement of provider.arrangements.filter(isOpen)) {
      const named = new Set([...arrangement.serviceCountries, ...arrangement.dataLocations]);
      for (const countryCode of named.size > 0 ? named : [null]) {
        const row = countries.get(countryCode) ?? {providers: new Map(), arrangements: 0, material: 0};
        row.providers.set(provider.id, {id: provider.id, name: provider.legalName});
        row.arrangements += 1;
        row.material += arrangement.materiality === MATERIALITY.material ? 1 : 0;
        countries.set(countryCode, row);
      }
    }
  }
  const byJurisdiction = [...countries.entries()]
    .map(([countryCode, row]) => ({countryCode, providers: [...row.providers.values()], arrangements: row.arrangements, material: row.material}))
    .sort((a, b) => Number(a.countryCode === null) - Number(b.countryCode === null) || b.arrangements - a.arrangements || (a.countryCode ?? '').localeCompare(b.countryCode ?? ''));
  return {byProvider, byJurisdiction};
}

/** T03 one provider record: names match ignoring case, spaces and trailing punctuation ("Northwind Cloud Ltd."). */
const nameKey = (name: string) => name.toLowerCase().replace(/[\s.,;:!?]+$/u, '').replace(/\s+/gu, '');

/**
 * AC4: the suppliers (`apps.vendor`) and hosting providers (`app_hosting.provider`) the register names, each with its
 * active apps not yet linked to the provider of that name, and that provider when the entity has one. Only suggestions:
 * nothing is linked or overwritten until a person confirms.
 */
async function providerSuggestions(db: AppDatabase, workspaceId: string, providers: ProviderView[]): Promise<ProviderSuggestion[]> {
  const active = and(eq(apps.workspaceId, workspaceId), isNull(apps.archivedAt));
  const [vendors, hosts] = await Promise.all([
    db.select({name: apps.vendor, appId: apps.id, appName: apps.name}).from(apps).where(active),
    db.select({name: appHosting.provider, appId: apps.id, appName: apps.name}).from(appHosting).innerJoin(apps, eq(apps.id, appHosting.appId)).where(active),
  ]);
  const byName = new Map<string, ProviderSuggestion>();
  const add = (rows: {name: string | null; appId: string; appName: string}[], source: ProviderSuggestionSource) => {
    for (const row of rows) {
      const name = row.name?.trim();
      if (!name) continue;
      const suggestion = byName.get(nameKey(name)) ?? {name, sources: [], providerId: null, apps: []};
      if (!suggestion.sources.includes(source)) suggestion.sources.push(source);
      if (!suggestion.apps.some((app) => app.id === row.appId)) suggestion.apps.push({id: row.appId, name: row.appName});
      byName.set(nameKey(name), suggestion);
    }
  };
  add(vendors, PROVIDER_SUGGESTION_SOURCE.vendor);
  add(hosts, PROVIDER_SUGGESTION_SOURCE.hosting);
  const providerOf = new Map(providers.map((provider) => [nameKey(provider.legalName), provider]));
  return [...byName.entries()]
    .map(([key, suggestion]) => {
      const provider = providerOf.get(key);
      const linked = new Set(provider?.apps.map((app) => app.id) ?? []);
      const unlinked = suggestion.apps.filter((app) => !linked.has(app.id)).sort((a, b) => a.name.localeCompare(b.name));
      return {...suggestion, providerId: provider?.id ?? null, apps: unlinked};
    })
    .filter((suggestion) => suggestion.apps.length > 0)
    .sort((a, b) => b.apps.length - a.apps.length || a.name.localeCompare(b.name));
}

/** The Providers tab: every provider of the entity, the concentration view and the register's suggestions. Callers check access first. */
export async function providerRegister(db: AppDatabase, workspaceId: string, entityId: string): Promise<ProviderRegister> {
  const providers = await providerViews(db, workspaceId, entityId);
  return {providers, concentration: concentrationOf(providers), suggestions: await providerSuggestions(db, workspaceId, providers)};
}

/** The entity a provider of this workspace belongs to; a 404 when unknown, or when it is not the entity in the path. */
async function providerEntity(db: AppDatabase, workspaceId: string, providerId: string, entityId?: string): Promise<string> {
  const [row] = isUuid(providerId)
    ? await db
        .select({entityId: cimaProviders.entityId})
        .from(cimaProviders)
        .where(and(eq(cimaProviders.workspaceId, workspaceId), eq(cimaProviders.id, providerId), entityId ? eq(cimaProviders.entityId, entityId) : undefined))
    : [];
  if (!row) {
    throw new NotFoundError(PROVIDER_NOT_FOUND);
  }
  return row.entityId;
}

/** One provider with its apps, arrangements and history, newest change first. Callers check access to the entity first. */
export async function getProvider(db: AppDatabase, workspaceId: string, providerId: string, entityId?: string): Promise<ProviderDetail> {
  const ownEntityId = await providerEntity(db, workspaceId, providerId, entityId);
  const [provider] = await providerViews(db, workspaceId, ownEntityId, providerId);
  const subjects = [provider.id, ...provider.arrangements.map((arrangement) => arrangement.id)];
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
    .where(and(eq(auditEvents.workspaceId, workspaceId), inArray(auditEvents.subjectId, subjects), inArray(auditEvents.subjectKind, [AUDIT_SUBJECT.cimaProvider, AUDIT_SUBJECT.cimaArrangement])))
    .orderBy(desc(auditEvents.seq));
  const history = events.map(({subjectKind, subjectId, ...event}) => ({...event, action: event.action as AuditAction, arrangementId: subjectKind === AUDIT_SUBJECT.cimaArrangement ? subjectId : null}));
  return {...provider, history};
}

/** One arrangement, as its provider lists it. Callers check access to the entity first. */
export async function getArrangement(db: AppDatabase, workspaceId: string, arrangementId: string, entityId?: string): Promise<ArrangementView> {
  const [row] = isUuid(arrangementId)
    ? await db
        .select({providerId: cimaArrangements.providerId, entityId: cimaArrangements.entityId})
        .from(cimaArrangements)
        .where(and(eq(cimaArrangements.workspaceId, workspaceId), eq(cimaArrangements.id, arrangementId), entityId ? eq(cimaArrangements.entityId, entityId) : undefined))
    : [];
  if (!row) {
    throw new NotFoundError(ARRANGEMENT_NOT_FOUND);
  }
  const [provider] = await providerViews(db, workspaceId, row.entityId, row.providerId);
  return provider.arrangements.find((arrangement) => arrangement.id === arrangementId)!;
}

/** A contributor, the compliance owner or a tenant admin adds a provider, with the apps a person confirmed for it (AC1, AC4). */
export async function createProvider(db: AppDatabase, workspaceId: string, entityId: string, input: ProviderInput, actor: Actor, caller: EntityCaller, now = new Date()): Promise<ProviderDetail> {
  const provider = newProvider(input);
  const appIds = idList(input.appIds, 'appIds', PROVIDER_APPS_MAX);
  const id = newId();
  await withNameTaken(() =>
    db.transaction(async (tx) => {
      await assertMayRecord(tx, workspaceId, entityId, caller);
      await assertApps(tx, workspaceId, appIds);
      await tx.insert(cimaProviders).values({id, workspaceId, entityId, ...provider, createdAt: now, updatedAt: now});
      await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.providerAdded, subjectKind: AUDIT_SUBJECT.cimaProvider, subjectId: id}, actor, now);
      await insertAppLinks(tx, workspaceId, entityId, id, appIds, actor, now);
    }),
  );
  return getProvider(db, workspaceId, id, entityId);
}

/** Only the fields sent change, each kept in the history (AC1). Sending what is already there records nothing. */
export async function updateProvider(db: AppDatabase, workspaceId: string, entityId: string, providerId: string, input: ProviderInput, actor: Actor, caller: EntityCaller, now = new Date()): Promise<ProviderDetail> {
  await providerEntity(db, workspaceId, providerId, entityId);
  await withNameTaken(() =>
    db.transaction(async (tx) => {
      await assertMayRecord(tx, workspaceId, entityId, caller);
      const [row] = await tx.select().from(cimaProviders).where(eq(cimaProviders.id, providerId)).for('no key update');
      const after = newProvider({...row, ...input});
      const changed = PROVIDER_FIELDS.filter((field) => row[field] !== after[field]);
      if (changed.length === 0) {
        return;
      }
      await tx.update(cimaProviders).set({...after, updatedAt: now}).where(eq(cimaProviders.id, providerId));
      await recordChanges(tx, workspaceId, {action: AUDIT_ACTION.providerChanged, subjectKind: AUDIT_SUBJECT.cimaProvider, subjectId: providerId}, {changed, notes: PROVIDER_NOTES, before: row, after}, actor, now);
    }),
  );
  return getProvider(db, workspaceId, providerId, entityId);
}

/** AC4: a person confirms apps from the register as relying on this provider. The apps themselves are not changed. */
export async function linkProviderApps(db: AppDatabase, workspaceId: string, entityId: string, providerId: string, input: {appIds?: unknown}, actor: Actor, caller: EntityCaller, now = new Date()): Promise<ProviderDetail> {
  const appIds = idList(input.appIds, 'appIds', PROVIDER_APPS_MAX);
  if (appIds.length === 0) {
    throw new ValidationError('appIds must name at least one application');
  }
  await providerEntity(db, workspaceId, providerId, entityId);
  await db.transaction(async (tx) => {
    await assertMayRecord(tx, workspaceId, entityId, caller);
    await assertApps(tx, workspaceId, appIds);
    await insertAppLinks(tx, workspaceId, entityId, providerId, appIds, actor, now);
  });
  return getProvider(db, workspaceId, providerId, entityId);
}

/** [99] A not-material arrangement needs no due diligence to be active; any other only once its review is done and current. */
const needsReviewToActivate = (arrangement: Arrangement) => arrangement.status === ARRANGEMENT_STATUS.active && arrangement.materiality !== MATERIALITY.notMaterial;

/**
 * [99] Review before approval (spec F05): an arrangement becomes active only once its due diligence is done and its next
 * review has not passed, or while an exception approved for it is in force. Refused (400) with the reason otherwise.
 */
async function assertMayActivate(tx: AppDatabase, arrangementId: string, arrangement: Arrangement, today: string): Promise<void> {
  const recordedAreas = await recordedAreaCount(tx, arrangementId);
  const isCurrent = isDueDiligenceDone(arrangement, recordedAreas) && arrangement.nextReviewOn !== null && arrangement.nextReviewOn >= today;
  const exceptions = await tx.select().from(cimaDueDiligenceExceptions).where(eq(cimaDueDiligenceExceptions.arrangementId, arrangementId));
  const isExcepted = exceptions.some((exception) => exceptionStatus(exception, today) === EXCEPTION_STATUS.inForce);
  if (!isCurrent && !isExcepted) {
    throw new ValidationError(ACTIVATION_REFUSED);
  }
}

/**
 * [99] AC4: raising an arrangement to a high-risk criticality brings its next review forward to the policy's shorter
 * interval, counted from its last review. Lowering it never puts the review off: the earlier date stays.
 */
async function nextReviewFor(tx: AppDatabase, workspaceId: string, entityId: string, before: Arrangement, criticality: ArrangementCriticality | null): Promise<string | null> {
  if (before.dueDiligenceOn === null || before.nextReviewOn === null) {
    return before.nextReviewOn;
  }
  const sooner = addMonthsIso(before.dueDiligenceOn, reviewMonthsFor(await riskPolicyOf(tx, workspaceId, entityId), criticality));
  return sooner < before.nextReviewOn ? sooner : before.nextReviewOn;
}

/** AC1: an outsourcing arrangement with the provider, proposed unless sent otherwise. Materiality left out is unknown, a gap. */
export async function createArrangement(db: AppDatabase, workspaceId: string, entityId: string, providerId: string, input: ArrangementInput, actor: Actor, caller: EntityCaller, now = new Date()): Promise<ArrangementView> {
  const arrangement = newArrangement(input);
  if (DUE_DILIGENCE_REVIEW_FIELDS.some((field) => arrangement[field] !== null)) {
    throw new ValidationError(REVIEW_FIELDS_REFUSED);
  }
  // A new arrangement has no due diligence yet: it starts proposed, or active only when not material.
  if (needsReviewToActivate(arrangement)) {
    throw new ValidationError(ACTIVATION_REFUSED);
  }
  await providerEntity(db, workspaceId, providerId, entityId);
  const id = newId();
  await db.transaction(async (tx) => {
    await assertMayRecord(tx, workspaceId, entityId, caller);
    await assertOwner(tx, workspaceId, arrangement.ownerId);
    await tx.insert(cimaArrangements).values({id, workspaceId, entityId, providerId, ...arrangementColumns(arrangement), createdAt: now, updatedAt: now});
    await insertLocations(tx, workspaceId, entityId, id, arrangement);
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.arrangementAdded, subjectKind: AUDIT_SUBJECT.cimaArrangement, subjectId: id}, actor, now);
  });
  return getArrangement(db, workspaceId, id, entityId);
}

const sameValue = (a: unknown, b: unknown) => (Array.isArray(a) && Array.isArray(b) ? a.join() === b.join() : a === b);

/** The arrangement as stored, locked for the change, with its countries. */
async function lockedArrangement(tx: AppDatabase, arrangementId: string): Promise<Arrangement> {
  const [row] = await tx.select().from(cimaArrangements).where(eq(cimaArrangements.id, arrangementId)).for('no key update');
  const locations = await tx.select().from(cimaArrangementLocations).where(eq(cimaArrangementLocations.arrangementId, arrangementId)).orderBy(asc(cimaArrangementLocations.countryCode));
  const countries = (kind: string) => locations.filter((location) => location.kind === kind).map((location) => location.countryCode);
  return {...row, serviceCountries: countries(LOCATION_KIND.service), dataLocations: countries(LOCATION_KIND.data)};
}

/**
 * AC1: only the fields sent change, each kept in the history (notes by name only). A terminated arrangement stays
 * terminated: its exit and data-return evidence can still be recorded. An owner who has since left is kept when sent back.
 * [99] Becoming active needs due diligence done or an exception in force; a higher criticality can bring the review forward.
 */
export async function updateArrangement(db: AppDatabase, workspaceId: string, entityId: string, arrangementId: string, input: ArrangementInput, actor: Actor, caller: EntityCaller, now = new Date()): Promise<ArrangementView> {
  await getArrangement(db, workspaceId, arrangementId, entityId);
  await db.transaction(async (tx) => {
    await assertMayRecord(tx, workspaceId, entityId, caller);
    const before = await lockedArrangement(tx, arrangementId);
    const isTerminated = before.status === ARRANGEMENT_STATUS.terminated;
    if (isTerminated && input.status !== undefined && input.status !== before.status) {
      throw new ValidationError('A terminated arrangement stays terminated: add a new arrangement instead');
    }
    // Each field sent is read as for a new arrangement; a field left out keeps its value.
    const after = newArrangement({...before, ...input, status: isTerminated ? undefined : (input.status ?? before.status)});
    if (isTerminated) {
      after.status = ARRANGEMENT_STATUS.terminated;
    }
    const changed = ARRANGEMENT_FIELDS.filter((field) => !sameValue(before[field], after[field]));
    if (changed.length === 0) {
      return;
    }
    if (changed.some((field) => (DUE_DILIGENCE_REVIEW_FIELDS as readonly string[]).includes(field))) {
      throw new ValidationError(REVIEW_FIELDS_REFUSED);
    }
    if (changed.includes('criticality')) {
      after.nextReviewOn = await nextReviewFor(tx, workspaceId, entityId, before, after.criticality);
    }
    if (changed.includes('status') && needsReviewToActivate(after)) {
      await assertMayActivate(tx, arrangementId, after, await entityToday(tx, workspaceId, entityId, now));
    }
    if (after.ownerId !== before.ownerId) {
      await assertOwner(tx, workspaceId, after.ownerId);
    }
    if (changed.includes('serviceCountries') || changed.includes('dataLocations')) {
      await tx.delete(cimaArrangementLocations).where(eq(cimaArrangementLocations.arrangementId, arrangementId));
      await insertLocations(tx, workspaceId, entityId, arrangementId, after);
    }
    await tx.update(cimaArrangements).set({...arrangementColumns(after), updatedAt: now}).where(eq(cimaArrangements.id, arrangementId));
    // The history lists every field written, the next review brought forward with it.
    const written = ARRANGEMENT_FIELDS.filter((field) => !sameValue(before[field], after[field]));
    await recordChanges(tx, workspaceId, {action: AUDIT_ACTION.arrangementChanged, subjectKind: AUDIT_SUBJECT.cimaArrangement, subjectId: arrangementId}, {changed: written, notes: ARRANGEMENT_NOTES, before, after}, actor, now);
  });
  return getArrangement(db, workspaceId, arrangementId, entityId);
}

/**
 * T03: terminating keeps the arrangement and its history; until exit and data-return evidence are recorded, each is a
 * gap. The date is today unless given, never in the future and never before the start. The history names the evidence
 * given. An arrangement already terminated is refused: its evidence is recorded by changing it. [104] T08: it also adds
 * its exit tasks (data return or destruction, and the exit plan) when they are missing.
 */
export async function terminateArrangement(
  db: AppDatabase,
  workspaceId: string,
  entityId: string,
  arrangementId: string,
  input: {terminatedOn?: unknown; exitEvidence?: unknown; dataReturnEvidence?: unknown},
  actor: Actor,
  caller: EntityCaller,
  now = new Date(),
): Promise<ArrangementView> {
  const today = todayIso();
  const terminatedOn = optionalDate(input.terminatedOn, 'termination date') ?? today;
  if (terminatedOn > today) {
    throw new ValidationError('The termination date cannot be in the future: terminate it on the day it ends');
  }
  const evidence = {exitEvidence: optionalNote(input.exitEvidence, 'exit evidence'), dataReturnEvidence: optionalNote(input.dataReturnEvidence, 'data-return evidence')};
  const given = (Object.keys(evidence) as (keyof typeof evidence)[]).filter((field) => evidence[field] !== null);
  await getArrangement(db, workspaceId, arrangementId, entityId);
  await db.transaction(async (tx) => {
    await assertMayRecord(tx, workspaceId, entityId, caller);
    const before = await lockedArrangement(tx, arrangementId);
    if (before.status === ARRANGEMENT_STATUS.terminated) {
      throw new ValidationError('This arrangement is already terminated: record its evidence by changing it');
    }
    if (before.startOn && terminatedOn < before.startOn) {
      throw new ValidationError('The termination date cannot be before the start date');
    }
    const recorded = Object.fromEntries(given.map((field) => [field, evidence[field]]));
    await tx.update(cimaArrangements).set({status: ARRANGEMENT_STATUS.terminated, terminatedOn, ...recorded, updatedAt: now}).where(eq(cimaArrangements.id, arrangementId));
    await recordEvent(
      tx,
      workspaceId,
      {action: AUDIT_ACTION.arrangementTerminated, subjectKind: AUDIT_SUBJECT.cimaArrangement, subjectId: arrangementId, fromValue: before.status, toValue: terminatedOn, note: given.join(', ') || null},
      actor,
      now,
    );
    await promptExitTasks(tx, workspaceId, entityId, {id: arrangementId, isNonIt: before.isNonIt, hasCyberExposure: before.hasCyberExposure}, actor, now);
  });
  return getArrangement(db, workspaceId, arrangementId, entityId);
}

const yesNo = (value: boolean | null) => (value === null ? CSV_UNKNOWN : value ? YES : NO);

/**
 * T03: the register as CSV, on demand: every open (not terminated) arrangement of the entity, the set the concentration
 * counts, with its status; unknown materiality written as "unknown", with its gaps. Owners by name only, never an email; cells safe from spreadsheet formulas (toCsv).
 */
export async function exportProvidersCsv(db: AppDatabase, workspaceId: string, entityId: string): Promise<string> {
  const providers = await providerViews(db, workspaceId, entityId);
  const rows = providers.flatMap((provider) =>
    provider.arrangements
      .filter(isOpen)
      .map((arrangement) => [
        provider.legalName,
        yesNo(provider.isAffiliate),
        arrangement.service,
        yesNo(arrangement.isNonIt),
        yesNo(arrangement.hasCyberExposure),
        arrangement.materiality ?? CSV_UNKNOWN,
        arrangement.materialityRationale ?? '',
        arrangement.criticality ?? '',
        arrangement.owner?.name ?? '',
        arrangement.serviceCountries.join(' '),
        arrangement.dataLocations.join(' '),
        arrangement.subcontractors ?? '',
        arrangement.startOn ?? '',
        arrangement.endOn ?? '',
        arrangement.status,
        arrangement.dueDiligenceStatus ?? CSV_UNKNOWN,
        arrangement.dueDiligenceOn ?? '',
        arrangement.nextReviewOn ?? '',
        arrangement.exitPlan ?? '',
        arrangement.recoveryCommitments ?? '',
        arrangement.contractUrl ?? '',
        provider.apps.map((app) => app.name).join('; '),
        arrangement.gaps.join(' '),
      ]),
  );
  return toCsv([[...PROVIDER_CSV_COLUMNS], ...rows]);
}
