import {and, asc, desc, eq, inArray, isNull} from 'drizzle-orm';
import {
  ARRANGEMENT_COUNTRIES_MAX,
  ARRANGEMENT_CRITICALITIES,
  ARRANGEMENT_GAP,
  ARRANGEMENT_OPEN_STATUSES,
  ARRANGEMENT_STATUS,
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  COUNTRY_CODE_PATTERN,
  CSV_UNKNOWN,
  DUE_DILIGENCE_STATUS,
  DUE_DILIGENCE_STATUSES,
  ENTITY_ACTION,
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
  type ArrangementCriticality,
  type ArrangementGap,
  type ArrangementStatus,
  type AuditAction,
  type DueDiligenceStatus,
  type Materiality,
  type ProviderSuggestionSource,
} from '@/lib/constants';
import {toCsv} from '@/lib/csv';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {appHosting, apps, auditEvents, cimaArrangementLocations, cimaArrangements, cimaProviderApps, cimaProviders, legalEntities, people} from '@/lib/db/schema';
import {todayIso} from '@/lib/notice-alerts';
import {actorColumns, type Actor} from './actor';
import {NotFoundError, ValidationError, isUniqueViolation} from './errors';
import {assertEntityAccess, type EntityCaller, type NamedRef} from './legal-entities';
import {atMost, optionalDate, optionalLine, optionalText, optionalWebUrl} from './validation';

/**
 * [97] CIMA providers and outsourcing arrangements (spec F03; R1 §6.5). One provider record per outside party and legal
 * entity, with the register's apps a person linked to it and its arrangements. An arrangement's materiality is a
 * decision with a rationale, and unknown until someone records it: it is a gap, never "not material". Every change is
 * an audit event naming the fields, never their values, so the history holds no personal data. Terminating an
 * arrangement keeps it and its history and asks for exit and data-return evidence. Every write checks the caller's
 * entity role again inside its own transaction (`assertEntityAccess`, `record`), and an archived entity is read-only.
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
  createdAt: Date;
  updatedAt: Date;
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

/** One change in a provider's history: what was done and by whom; the note names fields, never their values. */
export type ProviderHistoryEvent = {id: string; occurredAt: Date; actor: string; action: AuditAction; arrangementId: string | null; note: string | null};

export type ProviderDetail = ProviderView & {history: ProviderHistoryEvent[]};

export type ProviderConcentration = {
  byProvider: {provider: NamedRef; arrangements: number; material: number; unknownMateriality: number; apps: number}[];
  byJurisdiction: {countryCode: string; providers: NamedRef[]; arrangements: number; material: number}[];
};

/** AC4: a supplier or hosting provider named in the register, with the apps that name it, for a person to confirm. */
export type ProviderSuggestion = {name: string; sources: ProviderSuggestionSource[]; providerId: string | null; apps: NamedRef[]};

export type ProviderRegister = {providers: ProviderView[]; concentration: ProviderConcentration; suggestions: ProviderSuggestion[]};

const PROVIDER_NOT_FOUND = 'Provider not found';
const ARRANGEMENT_NOT_FOUND = 'Arrangement not found';
const IN_WRITE = {isLocked: true};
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

/** ISO 3166-1 alpha-2 codes, upper case, each named once. */
function countryCodes(value: unknown, label: string): string[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value) || value.some((code) => typeof code !== 'string' || !COUNTRY_CODE_PATTERN.test(code.trim().toUpperCase()))) {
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

/** An arrangement from `input`; a value left out is unknown (null), or active for the status. Terminated has its own route. */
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
    status: nullOrOneOf(input.status, ARRANGEMENT_OPEN_STATUSES, 'Status') ?? ARRANGEMENT_STATUS.active,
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

/**
 * What an arrangement is missing (T03). Unknown materiality is a gap; a material one needs a contract and complete due
 * diligence; a terminated one needs exit and data-return evidence. A gap is shown, never filled with a default.
 */
export function arrangementGaps(arrangement: Pick<Arrangement, 'materiality' | 'materialityRationale' | 'contractUrl' | 'dueDiligenceStatus' | 'status' | 'exitEvidence' | 'dataReturnEvidence' | 'ownerId'>): ArrangementGap[] {
  const isMaterial = arrangement.materiality === MATERIALITY.material;
  const isTerminated = arrangement.status === ARRANGEMENT_STATUS.terminated;
  const gaps: [boolean, ArrangementGap][] = [
    [arrangement.materiality === null, ARRANGEMENT_GAP.materialityUnknown],
    [arrangement.materiality !== null && !arrangement.materialityRationale, ARRANGEMENT_GAP.rationaleMissing],
    [!isTerminated && isMaterial && !arrangement.contractUrl, ARRANGEMENT_GAP.contractMissing],
    [!isTerminated && isMaterial && arrangement.dueDiligenceStatus !== DUE_DILIGENCE_STATUS.complete, ARRANGEMENT_GAP.dueDiligenceMissing],
    [isTerminated && !arrangement.exitEvidence, ARRANGEMENT_GAP.exitEvidenceMissing],
    [isTerminated && !arrangement.dataReturnEvidence, ARRANGEMENT_GAP.dataReturnEvidenceMissing],
    [arrangement.ownerId === null, ARRANGEMENT_GAP.ownerMissing],
  ];
  return gaps.filter(([isMissing]) => isMissing).map(([, gap]) => gap);
}

async function recordEvent(
  tx: AppDatabase,
  workspaceId: string,
  event: {action: AuditAction; subjectKind: typeof AUDIT_SUBJECT.cimaProvider | typeof AUDIT_SUBJECT.cimaArrangement; subjectId: string; toValue?: string | null; note?: string | null},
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
    toValue: event.toValue ?? null,
    note: event.note ?? null,
  });
}

/** The caller may record on the entity (checked again, locked, in this transaction), and the entity is not archived. */
async function assertMayRecord(tx: AppDatabase, workspaceId: string, entityId: string, caller: EntityCaller): Promise<void> {
  await assertEntityAccess(tx, workspaceId, entityId, caller, ENTITY_ACTION.record, IN_WRITE);
  const [entity] = await tx.select({archivedAt: legalEntities.archivedAt}).from(legalEntities).where(eq(legalEntities.id, entityId)).for('share');
  if (entity?.archivedAt) {
    throw new ValidationError('This legal entity is archived: its records can no longer be changed');
  }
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

async function insertLocations(tx: AppDatabase, workspaceId: string, arrangementId: string, arrangement: Arrangement): Promise<void> {
  const rows = [
    ...arrangement.serviceCountries.map((countryCode) => ({kind: LOCATION_KIND.service, countryCode})),
    ...arrangement.dataLocations.map((countryCode) => ({kind: LOCATION_KIND.data, countryCode})),
  ];
  if (rows.length > 0) {
    await tx.insert(cimaArrangementLocations).values(rows.map((row) => ({id: newId(), workspaceId, arrangementId, ...row})));
  }
}

function withNameTaken<T>(write: () => Promise<T>): Promise<T> {
  return write().catch((error: unknown) => {
    throw isUniqueViolation(error) ? new ValidationError('A provider with this legal name is already recorded for this entity: add to that one') : error;
  });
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
      .where(and(eq(cimaProviderApps.workspaceId, workspaceId), inArray(cimaProviderApps.providerId, ids)))
      .orderBy(asc(apps.name), asc(apps.id)),
    db
      .select({arrangement: cimaArrangements, ownerName: people.name})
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
  const nameOf = new Map(providers.map((provider) => [provider.id, provider.legalName]));
  const views: ArrangementView[] = arrangements.map(({arrangement: row, ownerName}) => ({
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
    serviceCountries: countriesOf(row.id, LOCATION_KIND.service),
    dataLocations: countriesOf(row.id, LOCATION_KIND.data),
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
    gaps: arrangementGaps(row),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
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

const isOpen = (arrangement: ArrangementView) => arrangement.status !== ARRANGEMENT_STATUS.terminated;

/** AC3, T03: open arrangements grouped by provider and by jurisdiction (every country an arrangement runs from or keeps data in). */
export function concentrationOf(providers: ProviderView[]): ProviderConcentration {
  const byProvider = providers
    .map((provider) => {
      const open = provider.arrangements.filter(isOpen);
      return {
        provider: {id: provider.id, name: provider.legalName},
        arrangements: open.length,
        material: open.filter((arrangement) => arrangement.materiality === MATERIALITY.material).length,
        unknownMateriality: open.filter((arrangement) => arrangement.materiality === null).length,
        apps: provider.apps.length,
      };
    })
    .filter((row) => row.arrangements > 0 || row.apps > 0)
    .sort((a, b) => b.arrangements - a.arrangements || b.apps - a.apps || a.provider.name.localeCompare(b.provider.name));
  const countries = new Map<string, {providers: Map<string, NamedRef>; arrangements: number; material: number}>();
  for (const provider of providers) {
    for (const arrangement of provider.arrangements.filter(isOpen)) {
      for (const countryCode of new Set([...arrangement.serviceCountries, ...arrangement.dataLocations])) {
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
    .sort((a, b) => b.arrangements - a.arrangements || a.countryCode.localeCompare(b.countryCode));
  return {byProvider, byJurisdiction};
}

const nameKey = (name: string) => name.trim().toLowerCase();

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
    .select({id: auditEvents.id, occurredAt: auditEvents.occurredAt, actor: auditEvents.actor, action: auditEvents.action, subjectKind: auditEvents.subjectKind, subjectId: auditEvents.subjectId, note: auditEvents.note})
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

/** Only the fields sent change; the audit note names them. Sending what is already there records nothing. */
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
      await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.providerChanged, subjectKind: AUDIT_SUBJECT.cimaProvider, subjectId: providerId, note: changed.join(', ')}, actor, now);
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

/** AC1: an outsourcing arrangement with the provider. Materiality left out is unknown, a gap. */
export async function createArrangement(db: AppDatabase, workspaceId: string, entityId: string, providerId: string, input: ArrangementInput, actor: Actor, caller: EntityCaller, now = new Date()): Promise<ArrangementView> {
  const arrangement = newArrangement(input);
  await providerEntity(db, workspaceId, providerId, entityId);
  const id = newId();
  await db.transaction(async (tx) => {
    await assertMayRecord(tx, workspaceId, entityId, caller);
    await assertOwner(tx, workspaceId, arrangement.ownerId);
    await tx.insert(cimaArrangements).values({id, workspaceId, entityId, providerId, ...arrangementColumns(arrangement), createdAt: now, updatedAt: now});
    await insertLocations(tx, workspaceId, id, arrangement);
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
 * AC1: only the fields sent change, and the audit note names them, never their values. A terminated arrangement stays
 * terminated: its exit and data-return evidence can still be recorded. An owner who has since left is kept when sent back.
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
    if (after.ownerId !== before.ownerId) {
      await assertOwner(tx, workspaceId, after.ownerId);
    }
    if (changed.includes('serviceCountries') || changed.includes('dataLocations')) {
      await tx.delete(cimaArrangementLocations).where(eq(cimaArrangementLocations.arrangementId, arrangementId));
      await insertLocations(tx, workspaceId, arrangementId, after);
    }
    await tx.update(cimaArrangements).set({...arrangementColumns(after), updatedAt: now}).where(eq(cimaArrangements.id, arrangementId));
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.arrangementChanged, subjectKind: AUDIT_SUBJECT.cimaArrangement, subjectId: arrangementId, note: changed.join(', ')}, actor, now);
  });
  return getArrangement(db, workspaceId, arrangementId, entityId);
}

/**
 * T03: terminating keeps the arrangement and its history; until exit and data-return evidence are recorded, each is a
 * gap. The date is today unless given. Terminating it again changes nothing.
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
  const terminatedOn = optionalDate(input.terminatedOn, 'termination date') ?? todayIso();
  const exitEvidence = optionalNote(input.exitEvidence, 'exit evidence');
  const dataReturnEvidence = optionalNote(input.dataReturnEvidence, 'data-return evidence');
  await getArrangement(db, workspaceId, arrangementId, entityId);
  await db.transaction(async (tx) => {
    await assertMayRecord(tx, workspaceId, entityId, caller);
    const [terminated] = await tx
      .update(cimaArrangements)
      .set({status: ARRANGEMENT_STATUS.terminated, terminatedOn, ...(exitEvidence && {exitEvidence}), ...(dataReturnEvidence && {dataReturnEvidence}), updatedAt: now})
      .where(and(eq(cimaArrangements.id, arrangementId), inArray(cimaArrangements.status, [...ARRANGEMENT_OPEN_STATUSES])))
      .returning({id: cimaArrangements.id});
    if (terminated) {
      await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.arrangementTerminated, subjectKind: AUDIT_SUBJECT.cimaArrangement, subjectId: arrangementId, toValue: terminatedOn}, actor, now);
    }
  });
  return getArrangement(db, workspaceId, arrangementId, entityId);
}

const yesNo = (value: boolean | null) => (value === null ? CSV_UNKNOWN : value ? YES : NO);

/**
 * T03: the register as CSV, on demand: every active arrangement of the entity, unknown materiality written as
 * "unknown", with its gaps. Owners by name only, never an email; cells safe from spreadsheet formulas (toCsv).
 */
export async function exportProvidersCsv(db: AppDatabase, workspaceId: string, entityId: string): Promise<string> {
  const providers = await providerViews(db, workspaceId, entityId);
  const rows = providers.flatMap((provider) =>
    provider.arrangements
      .filter((arrangement) => arrangement.status === ARRANGEMENT_STATUS.active)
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
