import {randomBytes} from 'node:crypto';
import {and, asc, desc, eq, getTableColumns, gt, inArray, isNotNull, isNull} from 'drizzle-orm';
import {
  API_ROUTES,
  API_SUB_ROUTE,
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  DATA_CLASSIFICATIONS,
  ENTITY_ACTION,
  EVIDENCE_DOWNLOAD_LINK_MS,
  EVIDENCE_DOWNLOAD_RATE_LIMIT,
  EVIDENCE_GAP,
  EVIDENCE_KIND,
  EVIDENCE_LINKS_MAX,
  EVIDENCE_RATE_WINDOW_MS,
  EVIDENCE_SCAN_BATCH,
  EVIDENCE_STATE,
  EVIDENCE_TEXT_MAX_LENGTH,
  EVIDENCE_TITLE_MAX_LENGTH,
  EVIDENCE_UPLOAD_RATE_LIMIT,
  HOLD_STATE,
  RETENTION_MEASURES,
  RETENTION_MONTHS_MAX,
  SCAN_STATUS,
  ASSET_LINK_MAX_LENGTH,
  type AuditAction,
  type DataClassification,
  type EntityAction,
  type EvidenceGap,
  type EvidenceKind,
  type EvidenceState,
  type RetentionMeasure,
  type ScanStatus,
} from '@/lib/constants';
import {todayIn} from '@/lib/contract-dates';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {apps, auditEvents, controlPacks, entityAssets, evidenceAssets, evidenceControls, evidenceDownloadLinks, evidenceItems, evidenceMeasures, evidenceRetention, evidenceVersions, legalEntities, memberships, packControls, users} from '@/lib/db/schema';
import type {Scanner} from '@/lib/clamav';
import {checkEvidenceFile, type CheckedFile} from '@/lib/evidence-files';
import {sha256Hex} from '@/lib/hash';
import {isIsoDateOnly} from '@/lib/notice-alerts';
import {createRateLimiter, type RateLimiter} from '@/lib/rate-limit';
import {actorColumns, SYSTEM_ACTOR, type Actor} from './actor';
import {versionState} from './cima-control-signals';
import {ForbiddenError, NotFoundError, RateLimitedError, ValidationError} from './errors';
import {assertEntityAccess, type EntityCaller} from './legal-entities';
import {isPlainObject, optionalLine, optionalText, optionalWebUrl, atMost} from './validation';

/**
 * [95] The evidence vault of a legal entity (spec F10, T10, S03; C5). An evidence record has a title, source, scope,
 * owner, classification, and versions: each a file kept in the database or a link, with its collection and expiry dates,
 * SHA-256 checksum and who added and who reviewed it. Replacing evidence adds a version; older ones keep their checksum.
 * A file waits for its malware scan (ClamAV) and is downloadable only once clean, through a short-lived link, as an
 * attachment; each download is an audit event. Only a person's review lets evidence verify a control, and only for the
 * controls it was reviewed for: linking another control asks for a new review. Evidence and its versions are added by a
 * person signed in, never an API key (keys read and download). Archived, never deleted; its files can be deleted only
 * past the retention of every measure it was ever linked to, and never on legal hold. Every change is an audit event:
 * non-free-text fields with their earlier and new values, free text by field name only.
 */

export type EvidenceVersionView = {
  id: string;
  version: number;
  kind: EvidenceKind;
  collectedOn: string;
  expiresOn: string;
  url: string | null;
  fileName: string | null;
  contentType: string | null;
  sizeBytes: number | null;
  sha256: string | null;
  scanStatus: ScanStatus | null;
  scannedAt: Date | null;
  addedByUserId: string | null;
  addedByName: string;
  reviewedByUserId: string | null;
  reviewedByName: string | null;
  reviewedAt: Date | null;
  filesDeletedAt: Date | null;
  /** A clean file whose bytes are kept. */
  isDownloadable: boolean;
  state: EvidenceState;
  createdAt: Date;
};

export type RetentionView = {measure: RetentionMeasure; retentionMonths: number | null; setByName: string | null; updatedAt: Date | null};

export type EvidenceView = {
  id: string;
  entityId: string;
  title: string;
  source: string | null;
  scope: string | null;
  /** Null when nobody is accountable: none was named, or they are no longer a member of the workspace. */
  owner: {id: string; name: string} | null;
  classification: DataClassification | null;
  isOnLegalHold: boolean;
  legalHoldReason: string | null;
  legalHoldByName: string | null;
  legalHoldAt: Date | null;
  archivedAt: Date | null;
  current: EvidenceVersionView;
  /** Newest first. */
  versions: EvidenceVersionView[];
  controlRefs: string[];
  assets: {id: string; name: string}[];
  /**
   * AC7: every measure its controls have ever come from, those with no period set, and until when its files are kept (null
   * while it was never linked to a control or a measure has no period: then they are kept until one is).
   */
  retention: {measures: RetentionMeasure[]; unset: RetentionMeasure[]; keptUntil: string | null};
  gaps: EvidenceGap[];
  createdAt: Date;
  updatedAt: Date;
};

export type EvidenceVault = {evidence: EvidenceView[]; retention: RetentionView[]};

export type EvidenceInput = {
  title?: unknown;
  source?: unknown;
  scope?: unknown;
  ownerUserId?: unknown;
  classification?: unknown;
  controlIds?: unknown;
  assetIds?: unknown;
};
export type VersionInput = {collectedOn?: unknown; expiresOn?: unknown; url?: unknown; file?: unknown};

type ItemRow = typeof evidenceItems.$inferSelect;
type VersionRow = Omit<typeof evidenceVersions.$inferSelect, 'bytes'>;

const EVIDENCE_NOT_FOUND = 'Evidence not found';
const DOWNLOAD_NOT_FOUND = 'This download link has expired or was already used: ask for a new one';
const IN_WRITE = {isLocked: true};
const MONTHS_PER_YEAR = 12;
const TOKEN_BYTES = 32;
/** Free-text fields: the history names them, never their text. */
const FREE_TEXT_FIELDS = ['title', 'source', 'scope'] as const;
/** The history's name for a review cleared because another control was linked. */
const REVIEW_FIELD = 'review';

/** AC8: uploads and downloads per person (or API key), in this server's memory. */
const allowUpload = createRateLimiter(EVIDENCE_UPLOAD_RATE_LIMIT, EVIDENCE_RATE_WINDOW_MS);
const allowDownload = createRateLimiter(EVIDENCE_DOWNLOAD_RATE_LIMIT, EVIDENCE_RATE_WINDOW_MS);
const UPLOADS = 'uploads';
const DOWNLOADS = 'downloads';

/** A 429 once this person (or API key) is past the limit. [103] The CSV import of outside results counts the same way. */
export function assertWithinRate(allow: RateLimiter, actor: Actor, what: string): void {
  const {isAllowed, retryAfterSeconds} = allow(actor.userId ?? actor.keyId ?? actor.name);
  if (!isAllowed) {
    throw new RateLimitedError(`Too many ${what} in a short time: try again in ${retryAfterSeconds} seconds`, retryAfterSeconds);
  }
}

/** AC8: an upload counts against the limit before its file is decoded or checked, so refused uploads count too. */
function assertUploadWithinRate(input: VersionInput, actor: Actor): void {
  if (input.file !== undefined && input.file !== null) {
    assertWithinRate(allowUpload, actor, UPLOADS);
  }
}

/** The signed-in person behind evidence or a decision (adding, a review, a legal hold, a deletion, a retention period): never an API key. */
function person(actor: Actor): {userId: string; name: string} {
  if (!actor.userId) {
    throw new ForbiddenError('Only a person signed in to App Register can do that: a script or an API key cannot');
  }
  return {userId: actor.userId, name: actor.name};
}

async function recordEvent(
  tx: AppDatabase,
  workspaceId: string,
  event: {action: AuditAction; subjectKind?: typeof AUDIT_SUBJECT.evidence | typeof AUDIT_SUBJECT.legalEntity; subjectId: string; fromValue?: string | null; toValue?: string | null; note?: string | null},
  actor: Actor,
  now: Date,
): Promise<void> {
  await tx.insert(auditEvents).values({
    id: newId(),
    workspaceId,
    occurredAt: now,
    ...actorColumns(actor),
    action: event.action,
    subjectKind: event.subjectKind ?? AUDIT_SUBJECT.evidence,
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
    throw new ValidationError('This legal entity is archived: its evidence can no longer be changed');
  }
  return entity;
}

async function itemRow(db: AppDatabase, workspaceId: string, entityId: string, evidenceId: string, isLocked: boolean): Promise<ItemRow> {
  const query = db
    .select()
    .from(evidenceItems)
    .where(and(eq(evidenceItems.workspaceId, workspaceId), eq(evidenceItems.entityId, entityId), eq(evidenceItems.id, evidenceId)));
  const [row] = isUuid(evidenceId) ? (isLocked ? await query.for('update') : await query) : [];
  if (!row) {
    throw new NotFoundError(EVIDENCE_NOT_FOUND);
  }
  return row;
}

/** An open record for a change: archived means closed. */
async function openItem(tx: AppDatabase, workspaceId: string, entityId: string, evidenceId: string): Promise<ItemRow> {
  const item = await itemRow(tx, workspaceId, entityId, evidenceId, true);
  if (item.archivedAt) {
    throw new ValidationError('This evidence is archived: it can no longer be changed');
  }
  return item;
}

/** Every column of a version but its bytes, which are read only to scan or download it. */
const ALL_VERSION_COLUMNS = getTableColumns(evidenceVersions);
const VERSION_COLUMNS = Object.fromEntries(Object.entries(ALL_VERSION_COLUMNS).filter(([key]) => key !== 'bytes')) as Omit<typeof ALL_VERSION_COLUMNS, 'bytes'>;

async function versionsOf(db: AppDatabase, workspaceId: string, evidenceIds: string[]): Promise<VersionRow[]> {
  if (evidenceIds.length === 0) {
    return [];
  }
  return db
    .select(VERSION_COLUMNS)
    .from(evidenceVersions)
    .where(and(eq(evidenceVersions.workspaceId, workspaceId), inArray(evidenceVersions.evidenceId, evidenceIds)))
    .orderBy(desc(evidenceVersions.version));
}

/** A strict calendar date (YYYY-MM-DD, a real day). */
function strictDate(value: unknown, label: string): string {
  if (typeof value !== 'string' || !isIsoDateOnly(value)) {
    throw new ValidationError(`${label} must be a date as YYYY-MM-DD`);
  }
  return value;
}

/** `iso` plus whole months; a day the month lacks becomes its last day (31 Jan + 1 month is 28 or 29 Feb). */
export function addMonthsIso(iso: string, months: number): string {
  const [year, month, day] = iso.split('-').map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.toISOString().slice(0, 10);
}

/** A control's retention measure: the one its source id starts with. */
function measureOf(sourceId: string): RetentionMeasure | null {
  return RETENTION_MEASURES.find((measure) => sourceId.startsWith(measure)) ?? null;
}

/** A list of ids from a JSON body: strings, at most EVIDENCE_LINKS_MAX, without repeats. */
function idList(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || value.some((id) => typeof id !== 'string') || value.length > EVIDENCE_LINKS_MAX) {
    throw new ValidationError(`${label} must be a list of at most ${EVIDENCE_LINKS_MAX} ids`);
  }
  return [...new Set(value as string[])];
}

/**
 * The control references of the entity's controls named by id (any loaded in-force pack version), for evidence and
 * findings; an unknown id is a 400. [105] T13, AC3: so is a control of a preview pack, a proposal not in force, so no
 * regulator-facing report ever prints a draft reference as if it were in force.
 */
export async function controlRefsOf(db: AppDatabase, workspaceId: string, entityId: string, value: unknown): Promise<string[]> {
  const ids = idList(value, 'controlIds');
  const known = ids.filter(isUuid);
  const rows = known.length
    ? await db
        .select({id: packControls.id, controlRef: packControls.controlRef, isPreview: controlPacks.isPreview})
        .from(packControls)
        .innerJoin(controlPacks, eq(controlPacks.id, packControls.packId))
        .where(and(eq(packControls.workspaceId, workspaceId), eq(packControls.entityId, entityId), inArray(packControls.id, known)))
    : [];
  if (rows.length !== ids.length) {
    throw new ValidationError('controlIds must be controls of this legal entity');
  }
  if (rows.some((row) => row.isPreview)) {
    throw new ValidationError('controlIds cannot name a control of a preview pack: it is a proposal, not in force');
  }
  return [...new Set(rows.map((row) => row.controlRef))].sort();
}

/** The entity's assets named by id, still linked to it; an unknown or removed one is a 400. */
async function assetIdsOf(db: AppDatabase, workspaceId: string, entityId: string, value: unknown): Promise<string[]> {
  const ids = idList(value, 'assetIds');
  const known = ids.filter(isUuid);
  const rows = known.length
    ? await db
        .select({id: entityAssets.id})
        .from(entityAssets)
        .where(and(eq(entityAssets.workspaceId, workspaceId), eq(entityAssets.entityId, entityId), isNull(entityAssets.removedAt), inArray(entityAssets.id, known)))
    : [];
  if (rows.length !== ids.length) {
    throw new ValidationError('assetIds must be assets of this legal entity');
  }
  return rows.map((row) => row.id).sort();
}

/** A member of this workspace who can own evidence; null clears the owner. */
export async function memberId(db: AppDatabase, workspaceId: string, value: unknown): Promise<string | null> {
  if (value === null) {
    return null;
  }
  const [member] =
    typeof value === 'string' && isUuid(value)
      ? await db
          .select({userId: memberships.userId})
          .from(memberships)
          .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, value.toLowerCase())))
      : [];
  if (!member) {
    throw new ValidationError('ownerUserId must be a member of this workspace');
  }
  return member.userId;
}

function classificationOf(value: unknown): DataClassification | null {
  if (value === null) {
    return null;
  }
  const found = DATA_CLASSIFICATIONS.find((allowed) => allowed === value);
  if (!found) {
    throw new ValidationError(`classification must be one of: ${DATA_CLASSIFICATIONS.join(', ')}`);
  }
  return found;
}

/** Optional text of at most EVIDENCE_TEXT_MAX_LENGTH characters. */
function longText(value: unknown, label: string): string | null {
  const text = optionalText(value, label);
  return text === null ? null : atMost(text, EVIDENCE_TEXT_MAX_LENGTH, label);
}

/** The fields sent, checked; a field left out is undefined and keeps its value. */
async function checkFields(db: AppDatabase, workspaceId: string, entityId: string, input: EvidenceInput) {
  const title = input.title === undefined ? undefined : optionalLine(input.title, 'title', EVIDENCE_TITLE_MAX_LENGTH);
  if (title === null) {
    throw new ValidationError('Title is required');
  }
  return {
    title,
    source: input.source === undefined ? undefined : longText(input.source, 'source'),
    scope: input.scope === undefined ? undefined : longText(input.scope, 'scope'),
    ownerUserId: input.ownerUserId === undefined ? undefined : await memberId(db, workspaceId, input.ownerUserId),
    classification: input.classification === undefined ? undefined : classificationOf(input.classification),
    controlRefs: input.controlIds === undefined ? undefined : await controlRefsOf(db, workspaceId, entityId, input.controlIds),
    assetIds: input.assetIds === undefined ? undefined : await assetIdsOf(db, workspaceId, entityId, input.assetIds),
  };
}

type CheckedVersion = {kind: EvidenceKind; collectedOn: string; expiresOn: string; url: string | null; file: CheckedFile | null};

/** A version's dates and its link or file. Collected today or earlier, in the entity's time zone; expiring after that. */
function checkVersion(input: VersionInput, today: string): CheckedVersion {
  const collectedOn = strictDate(input.collectedOn, 'collectedOn');
  const expiresOn = strictDate(input.expiresOn, 'expiresOn');
  if (collectedOn > today) {
    throw new ValidationError('collectedOn cannot be in the future');
  }
  if (expiresOn <= collectedOn) {
    throw new ValidationError('expiresOn must be after collectedOn');
  }
  const isFile = input.file !== undefined && input.file !== null;
  const hasUrl = input.url !== undefined && input.url !== null;
  if (isFile === hasUrl) {
    throw new ValidationError('Send either a file or a url: evidence is one or the other');
  }
  if (isFile) {
    if (!isPlainObject(input.file)) {
      throw new ValidationError('file must be an object: {name, contentBase64}');
    }
    return {kind: EVIDENCE_KIND.file, collectedOn, expiresOn, url: null, file: checkEvidenceFile(input.file)};
  }
  const url = optionalWebUrl(input.url, 'url', ASSET_LINK_MAX_LENGTH);
  if (!url) {
    throw new ValidationError('url is required');
  }
  return {kind: EVIDENCE_KIND.link, collectedOn, expiresOn, url, file: null};
}

async function insertVersion(tx: AppDatabase, owner: {workspaceId: string; entityId: string; evidenceId: string}, version: number, checked: CheckedVersion, actor: Actor, now: Date): Promise<void> {
  const {file} = checked;
  await tx.insert(evidenceVersions).values({
    id: newId(),
    ...owner,
    version,
    kind: checked.kind,
    collectedOn: checked.collectedOn,
    expiresOn: checked.expiresOn,
    url: checked.url,
    fileName: file?.fileName ?? null,
    contentType: file?.contentType ?? null,
    sizeBytes: file?.bytes.length ?? null,
    sha256: file ? sha256Hex(file.bytes) : null,
    bytes: file?.bytes ?? null,
    // C5: every file waits for its scan, whether or not a scanner is set up.
    scanStatus: file ? SCAN_STATUS.pending : null,
    addedByUserId: actor.userId ?? null,
    addedByName: actor.name,
    createdAt: now,
  });
}

async function replaceLinks(tx: AppDatabase, owner: {workspaceId: string; entityId: string; evidenceId: string}, links: {controlRefs?: string[]; assetIds?: string[]}, now: Date): Promise<void> {
  if (links.controlRefs !== undefined) {
    await tx.delete(evidenceControls).where(eq(evidenceControls.evidenceId, owner.evidenceId));
    if (links.controlRefs.length > 0) {
      await tx.insert(evidenceControls).values(links.controlRefs.map((controlRef) => ({id: newId(), ...owner, controlRef, createdAt: now})));
    }
  }
  if (links.assetIds !== undefined) {
    await tx.delete(evidenceAssets).where(eq(evidenceAssets.evidenceId, owner.evidenceId));
    if (links.assetIds.length > 0) {
      await tx.insert(evidenceAssets).values(links.assetIds.map((assetId) => ({id: newId(), ...owner, assetId, createdAt: now})));
    }
  }
}

/** AC7: remembers each retention measure the linked controls come from. A measure once linked is never forgotten. */
async function recordMeasures(tx: AppDatabase, owner: {workspaceId: string; entityId: string; evidenceId: string}, controlRefs: string[], now: Date): Promise<void> {
  if (controlRefs.length === 0) {
    return;
  }
  const sources = await tx
    .selectDistinct({sourceId: packControls.sourceId})
    .from(packControls)
    .where(and(eq(packControls.workspaceId, owner.workspaceId), eq(packControls.entityId, owner.entityId), inArray(packControls.controlRef, controlRefs)));
  const measures = [...new Set(sources.map((row) => measureOf(row.sourceId)).filter((measure) => measure !== null))];
  if (measures.length > 0) {
    await tx
      .insert(evidenceMeasures)
      .values(measures.map((measure) => ({id: newId(), ...owner, measure, createdAt: now})))
      .onConflictDoNothing();
  }
}

function versionView(row: VersionRow, today: string): EvidenceVersionView {
  const {id, version, kind, collectedOn, expiresOn, url, fileName, contentType, sizeBytes, sha256, scanStatus, scannedAt, addedByUserId, addedByName, reviewedByUserId, reviewedByName, reviewedAt, filesDeletedAt, createdAt} = row;
  return {
    id, version, kind, collectedOn, expiresOn, url, fileName, contentType, sizeBytes, sha256, scanStatus, scannedAt, addedByUserId, addedByName, reviewedByUserId, reviewedByName, reviewedAt, filesDeletedAt, createdAt,
    isDownloadable: kind === EVIDENCE_KIND.file && scanStatus === SCAN_STATUS.clean && filesDeletedAt === null,
    state: versionState(row, today),
  };
}

function gapsOf(item: ItemRow, owner: EvidenceView['owner'], current: EvidenceVersionView): EvidenceGap[] {
  const gaps: [boolean, EvidenceGap][] = [
    [owner === null, EVIDENCE_GAP.owner],
    [item.source === null, EVIDENCE_GAP.source],
    [item.scope === null, EVIDENCE_GAP.scope],
    [item.classification === null, EVIDENCE_GAP.classification],
    [current.scanStatus === SCAN_STATUS.pending, EVIDENCE_GAP.scan],
    [current.scanStatus === SCAN_STATUS.infected, EVIDENCE_GAP.infected],
    [current.state === EVIDENCE_STATE.stale, EVIDENCE_GAP.expired],
    [current.reviewedAt === null, EVIDENCE_GAP.review],
  ];
  return gaps.filter(([isMissing]) => isMissing).map(([, gap]) => gap);
}

/** S07: rows by their evidence record's id, each group in query order (a plain loop: Map.groupBy needs Node 21). */
function byEvidenceId<T extends {evidenceId: string}>(rows: T[]): Map<string, T[]> {
  const grouped = new Map<string, T[]>();
  for (const row of rows) {
    const group = grouped.get(row.evidenceId);
    if (group) {
      group.push(row);
    } else {
      grouped.set(row.evidenceId, [row]);
    }
  }
  return grouped;
}

/** The entity's evidence records as their views, newest first; `ids` narrows them. Callers check read access first. */
async function evidenceViews(db: AppDatabase, workspaceId: string, entityId: string, now: Date, ids?: string[]): Promise<EvidenceVault> {
  const [entity] = isUuid(entityId) ? await db.select().from(legalEntities).where(and(eq(legalEntities.workspaceId, workspaceId), eq(legalEntities.id, entityId))) : [];
  if (!entity) {
    throw new NotFoundError('Legal entity not found');
  }
  const today = todayIn(entity.timeZone, now);
  const scope = and(eq(evidenceItems.workspaceId, workspaceId), eq(evidenceItems.entityId, entityId), ...(ids ? [inArray(evidenceItems.id, ids)] : []));
  const items = await db
    .select({item: evidenceItems, ownerName: users.name, ownerIsMember: memberships.userId})
    .from(evidenceItems)
    .leftJoin(users, eq(users.id, evidenceItems.ownerUserId))
    .leftJoin(memberships, and(eq(memberships.userId, evidenceItems.ownerUserId), eq(memberships.workspaceId, workspaceId)))
    .where(scope)
    .orderBy(desc(evidenceItems.createdAt), asc(evidenceItems.id));
  const itemIds = items.map((row) => row.item.id);
  const [versions, controls, assets, retention, measureRows] = await Promise.all([
    versionsOf(db, workspaceId, itemIds),
    itemIds.length ? db.select().from(evidenceControls).where(and(eq(evidenceControls.workspaceId, workspaceId), inArray(evidenceControls.evidenceId, itemIds))) : [],
    itemIds.length
      ? db
          .select({evidenceId: evidenceAssets.evidenceId, id: entityAssets.id, name: apps.name})
          .from(evidenceAssets)
          .innerJoin(entityAssets, eq(entityAssets.id, evidenceAssets.assetId))
          .innerJoin(apps, eq(apps.id, entityAssets.appId))
          .where(and(eq(evidenceAssets.workspaceId, workspaceId), inArray(evidenceAssets.evidenceId, itemIds)))
          .orderBy(asc(apps.name))
      : [],
    listRetention(db, workspaceId, entityId),
    itemIds.length ? db.select({evidenceId: evidenceMeasures.evidenceId, measure: evidenceMeasures.measure}).from(evidenceMeasures).where(and(eq(evidenceMeasures.workspaceId, workspaceId), inArray(evidenceMeasures.evidenceId, itemIds))) : [],
  ]);
  const monthsOf = new Map(retention.map((row) => [row.measure, row.retentionMonths]));
  // S07: each record's rows are looked up by its id, grouped once (in query order), not scanned for per record.
  const versionsBy = byEvidenceId(versions);
  const controlsBy = byEvidenceId(controls);
  const assetsBy = byEvidenceId(assets);
  const measuresBy = byEvidenceId(measureRows);
  const evidence = items.map(({item, ownerName, ownerIsMember}) => {
    const own = (versionsBy.get(item.id) ?? []).map((row) => versionView(row, today));
    const [current] = own;
    const controlRefs = (controlsBy.get(item.id) ?? []).map((row) => row.controlRef).sort();
    const measures = (measuresBy.get(item.id) ?? []).map((row) => row.measure).sort();
    const unset = measures.filter((measure) => monthsOf.get(measure) == null);
    const longest = Math.max(0, ...measures.map((measure) => monthsOf.get(measure) ?? 0));
    const lastExpiry = own.map((version) => version.expiresOn).sort().at(-1)!;
    const owner = item.ownerUserId && ownerName && ownerIsMember ? {id: item.ownerUserId, name: ownerName} : null;
    return {
      id: item.id,
      entityId: item.entityId,
      title: item.title,
      source: item.source,
      scope: item.scope,
      owner,
      classification: item.classification,
      isOnLegalHold: item.isOnLegalHold,
      legalHoldReason: item.legalHoldReason,
      legalHoldByName: item.legalHoldByName,
      legalHoldAt: item.legalHoldAt,
      archivedAt: item.archivedAt,
      current,
      versions: own,
      controlRefs,
      assets: (assetsBy.get(item.id) ?? []).map(({id, name}) => ({id, name})),
      retention: {measures, unset, keptUntil: measures.length > 0 && unset.length === 0 ? addMonthsIso(lastExpiry, longest) : null},
      gaps: gapsOf(item, owner, current),
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    };
  });
  return {evidence, retention};
}

/** The entity's retention period per measure (null where none is set). */
export async function listRetention(db: AppDatabase, workspaceId: string, entityId: string): Promise<RetentionView[]> {
  const rows = await db.select().from(evidenceRetention).where(and(eq(evidenceRetention.workspaceId, workspaceId), eq(evidenceRetention.entityId, entityId)));
  return RETENTION_MEASURES.map((measure) => {
    const row = rows.find((candidate) => candidate.measure === measure);
    return {measure, retentionMonths: row?.retentionMonths ?? null, setByName: row?.setByName ?? null, updatedAt: row?.updatedAt ?? null};
  });
}

/** AC1: the entity's evidence records with every version, and its retention per measure. Callers check read access first. */
export async function listEvidence(db: AppDatabase, workspaceId: string, entityId: string, now = new Date()): Promise<EvidenceVault> {
  return evidenceViews(db, workspaceId, entityId, now);
}

export async function getEvidence(db: AppDatabase, workspaceId: string, entityId: string, evidenceId: string, now = new Date()): Promise<EvidenceView> {
  await itemRow(db, workspaceId, entityId, evidenceId, false);
  return (await evidenceViews(db, workspaceId, entityId, now, [evidenceId])).evidence[0];
}

/** A repeated write answers with the evidence as it is now (`replayBody`), found by its id alone. */
export async function getEvidenceById(db: AppDatabase, workspaceId: string, evidenceId: string): Promise<EvidenceView> {
  const [row] = isUuid(evidenceId) ? await db.select({entityId: evidenceItems.entityId}).from(evidenceItems).where(and(eq(evidenceItems.workspaceId, workspaceId), eq(evidenceItems.id, evidenceId))) : [];
  if (!row) {
    throw new NotFoundError(EVIDENCE_NOT_FOUND);
  }
  return getEvidence(db, workspaceId, row.entityId, evidenceId);
}

/** AC1, AC3: a contributor (or the compliance owner, or an Admin), signed in, adds evidence: a file (it waits for its scan) or a link. */
export async function addEvidence(db: AppDatabase, workspaceId: string, entityId: string, input: EvidenceInput & VersionInput, actor: Actor, caller: EntityCaller, now = new Date()): Promise<EvidenceView> {
  person(actor);
  assertUploadWithinRate(input, actor);
  const id = newId();
  await db.transaction(async (tx) => {
    const entity = await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    const fields = await checkFields(tx, workspaceId, entityId, input);
    if (fields.title === undefined) {
      throw new ValidationError('Title is required');
    }
    const version = checkVersion(input, todayIn(entity.timeZone, now));
    await tx.insert(evidenceItems).values({
      id,
      workspaceId,
      entityId,
      title: fields.title,
      source: fields.source ?? null,
      scope: fields.scope ?? null,
      ownerUserId: fields.ownerUserId ?? null,
      classification: fields.classification ?? null,
      createdAt: now,
      updatedAt: now,
    });
    const owner = {workspaceId, entityId, evidenceId: id};
    await insertVersion(tx, owner, 1, version, actor, now);
    await replaceLinks(tx, owner, {controlRefs: fields.controlRefs ?? [], assetIds: fields.assetIds ?? []}, now);
    await recordMeasures(tx, owner, fields.controlRefs ?? [], now);
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.evidenceAdded, subjectId: id, toValue: version.kind}, actor, now);
  });
  return getEvidence(db, workspaceId, entityId, id, now);
}

/** AC5: the current version's review no longer covers every linked control: it is cleared, and the history keeps which version lost it. */
async function clearReview(tx: AppDatabase, workspaceId: string, evidenceId: string, actor: Actor, now: Date): Promise<void> {
  const [current] = await tx
    .select({id: evidenceVersions.id, version: evidenceVersions.version, reviewedAt: evidenceVersions.reviewedAt})
    .from(evidenceVersions)
    .where(eq(evidenceVersions.evidenceId, evidenceId))
    .orderBy(desc(evidenceVersions.version))
    .limit(1);
  if (!current.reviewedAt) {
    return;
  }
  await tx.update(evidenceVersions).set({reviewedByUserId: null, reviewedByName: null, reviewedAt: null}).where(eq(evidenceVersions.id, current.id));
  await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.evidenceChanged, subjectId: evidenceId, note: REVIEW_FIELD, fromValue: String(current.version), toValue: null}, actor, now);
}

/** A field's value as the history keeps it: text, ids joined by spaces, or null for none. */
function historyValue(value: unknown): string | null {
  if (value === null || value === undefined || (Array.isArray(value) && value.length === 0)) {
    return null;
  }
  return Array.isArray(value) ? value.join(' ') : String(value);
}

/**
 * AC1, AC6: changes the fields sent (a field left out keeps its value, so an owner who has left never blocks another
 * change). One audit event per changed field with its earlier and new value; free text by field name only. AC5: a review
 * covers the controls it was given for, so linking another control clears the current version's review (an audit event)
 * and every linked control waits for a new one. Removing a link keeps it.
 */
export async function updateEvidence(db: AppDatabase, workspaceId: string, entityId: string, evidenceId: string, input: EvidenceInput, actor: Actor, caller: EntityCaller, now = new Date()): Promise<EvidenceView> {
  await db.transaction(async (tx) => {
    await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    const item = await openItem(tx, workspaceId, entityId, evidenceId);
    const fields = await checkFields(tx, workspaceId, entityId, input);
    const [controlRefs, assetIds] = await Promise.all([
      tx.select({ref: evidenceControls.controlRef}).from(evidenceControls).where(eq(evidenceControls.evidenceId, evidenceId)),
      tx.select({id: evidenceAssets.assetId}).from(evidenceAssets).where(eq(evidenceAssets.evidenceId, evidenceId)),
    ]);
    const before = {
      title: item.title,
      source: item.source,
      scope: item.scope,
      ownerUserId: item.ownerUserId,
      classification: item.classification,
      controlRefs: controlRefs.map((row) => row.ref).sort(),
      assetIds: assetIds.map((row) => row.id).sort(),
    };
    const keys = Object.keys(before) as (keyof typeof before)[];
    const changed = keys.filter((key) => fields[key] !== undefined && historyValue(fields[key]) !== historyValue(before[key]));
    if (changed.length === 0) {
      return;
    }
    const {title, source, scope, ownerUserId, classification} = fields;
    const owner = {workspaceId, entityId, evidenceId};
    await tx.update(evidenceItems).set({title, source, scope, ownerUserId, classification, updatedAt: now}).where(eq(evidenceItems.id, evidenceId));
    await replaceLinks(tx, owner, {controlRefs: fields.controlRefs, assetIds: fields.assetIds}, now);
    const addedRefs = (fields.controlRefs ?? []).filter((ref) => !before.controlRefs.includes(ref));
    await recordMeasures(tx, owner, addedRefs, now);
    if (addedRefs.length > 0) {
      await clearReview(tx, workspaceId, evidenceId, actor, now);
    }
    const freeText = changed.filter((key) => (FREE_TEXT_FIELDS as readonly string[]).includes(key));
    for (const key of changed.filter((name) => !freeText.includes(name))) {
      await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.evidenceChanged, subjectId: evidenceId, note: key, fromValue: historyValue(before[key]), toValue: historyValue(fields[key])}, actor, now);
    }
    if (freeText.length > 0) {
      await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.evidenceChanged, subjectId: evidenceId, note: freeText.join(', ')}, actor, now);
    }
  });
  return getEvidence(db, workspaceId, entityId, evidenceId, now);
}

/** T10: replacing evidence adds a version (a file or a link, with its dates), by a person signed in; every earlier version keeps its checksum. */
export async function replaceEvidence(db: AppDatabase, workspaceId: string, entityId: string, evidenceId: string, input: VersionInput, actor: Actor, caller: EntityCaller, now = new Date()): Promise<EvidenceView> {
  person(actor);
  assertUploadWithinRate(input, actor);
  await db.transaction(async (tx) => {
    const entity = await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    await openItem(tx, workspaceId, entityId, evidenceId);
    const version = checkVersion(input, todayIn(entity.timeZone, now));
    const [latest] = await tx.select({version: evidenceVersions.version}).from(evidenceVersions).where(eq(evidenceVersions.evidenceId, evidenceId)).orderBy(desc(evidenceVersions.version)).limit(1);
    const next = latest.version + 1;
    await insertVersion(tx, {workspaceId, entityId, evidenceId}, next, version, actor, now);
    await tx.update(evidenceItems).set({updatedAt: now}).where(eq(evidenceItems.id, evidenceId));
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.evidenceReplaced, subjectId: evidenceId, fromValue: String(latest.version), toValue: String(next)}, actor, now);
  });
  return getEvidence(db, workspaceId, entityId, evidenceId, now);
}

/**
 * AC5: the compliance owner or an independent reviewer (or an Admin), signed in, reviews the current version: never the
 * person who added it, never a file before its scan is clean, never an expired one. `version` must be the current one, so
 * nobody approves a replacement they have not seen. Only a reviewed version lets the evidence verify a control.
 */
export async function reviewEvidence(db: AppDatabase, workspaceId: string, entityId: string, evidenceId: string, input: {version?: unknown}, actor: Actor, caller: EntityCaller, now = new Date()): Promise<EvidenceView> {
  const reviewer = person(actor);
  await db.transaction(async (tx) => {
    const entity = await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.approve);
    await openItem(tx, workspaceId, entityId, evidenceId);
    const [current] = await tx.select(VERSION_COLUMNS).from(evidenceVersions).where(eq(evidenceVersions.evidenceId, evidenceId)).orderBy(desc(evidenceVersions.version)).limit(1).for('update');
    if (input.version !== current.version) {
      throw new ValidationError(`Review the current version: version ${current.version}`);
    }
    if (current.reviewedAt) {
      throw new ValidationError('This version has already been reviewed');
    }
    if (current.addedByUserId === reviewer.userId) {
      throw new ForbiddenError('You added this version: someone else must review it');
    }
    if (current.kind === EVIDENCE_KIND.file && current.scanStatus !== SCAN_STATUS.clean) {
      throw new ValidationError(current.scanStatus === SCAN_STATUS.infected ? 'This file failed the malware scan: it cannot be reviewed' : 'This file is waiting for its malware scan: review it once it is clean');
    }
    if (versionState(current, todayIn(entity.timeZone, now)) === EVIDENCE_STATE.stale) {
      throw new ValidationError('This version has expired: replace it with current evidence');
    }
    await tx.update(evidenceVersions).set({reviewedByUserId: reviewer.userId, reviewedByName: reviewer.name, reviewedAt: now}).where(eq(evidenceVersions.id, current.id));
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.evidenceReviewed, subjectId: evidenceId, toValue: String(current.version)}, actor, now);
  });
  return getEvidence(db, workspaceId, entityId, evidenceId, now);
}

/** AC6: archives the evidence: it stays as history and stops counting for its controls. Archiving it again is a 400. */
export async function archiveEvidence(db: AppDatabase, workspaceId: string, entityId: string, evidenceId: string, actor: Actor, caller: EntityCaller, now = new Date()): Promise<EvidenceView> {
  await db.transaction(async (tx) => {
    await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    await openItem(tx, workspaceId, entityId, evidenceId);
    await tx.update(evidenceItems).set({archivedAt: now, updatedAt: now}).where(eq(evidenceItems.id, evidenceId));
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.evidenceArchived, subjectId: evidenceId}, actor, now);
  });
  return getEvidence(db, workspaceId, entityId, evidenceId, now);
}

/**
 * AC7, T10: the compliance owner (or an Admin), signed in, puts evidence on legal hold with a reason, or takes it off.
 * While on hold its files cannot be deleted. Archived evidence can be held too. Asking for the state it is in is a 400.
 */
export async function setLegalHold(db: AppDatabase, workspaceId: string, entityId: string, evidenceId: string, input: {isOnHold?: unknown; reason?: unknown}, actor: Actor, caller: EntityCaller, now = new Date()): Promise<EvidenceView> {
  const holder = person(actor);
  if (typeof input.isOnHold !== 'boolean') {
    throw new ValidationError('isOnHold must be true or false');
  }
  const isOnHold = input.isOnHold;
  const reason = longText(input.reason, 'reason');
  if (isOnHold && !reason) {
    throw new ValidationError('Reason: say why the evidence is on legal hold');
  }
  await db.transaction(async (tx) => {
    await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.manage);
    const item = await itemRow(tx, workspaceId, entityId, evidenceId, true);
    if (item.isOnLegalHold === isOnHold) {
      throw new ValidationError(isOnHold ? 'This evidence is already on legal hold' : 'This evidence is not on legal hold');
    }
    await tx
      .update(evidenceItems)
      .set({isOnLegalHold: isOnHold, legalHoldReason: reason, legalHoldByUserId: holder.userId, legalHoldByName: holder.name, legalHoldAt: now, updatedAt: now})
      .where(eq(evidenceItems.id, evidenceId));
    const state = (value: boolean) => (value ? HOLD_STATE.on : HOLD_STATE.off);
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.evidenceHoldChanged, subjectId: evidenceId, fromValue: state(item.isOnLegalHold), toValue: state(isOnHold)}, actor, now);
  });
  return getEvidence(db, workspaceId, entityId, evidenceId, now);
}

/**
 * AC7, T10: the compliance owner (or an Admin), signed in, deletes the stored files of every version once the evidence is
 * past the longest retention of every measure it was ever linked to: never on legal hold, never for evidence never linked
 * to a control, never while one of its measures has no retention period set. The records, their checksums and the history
 * stay, and the evidence is archived. Deleting again is a 400.
 */
export async function deleteEvidenceFiles(db: AppDatabase, workspaceId: string, entityId: string, evidenceId: string, actor: Actor, caller: EntityCaller, now = new Date()): Promise<EvidenceView> {
  person(actor);
  await db.transaction(async (tx) => {
    const entity = await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.manage);
    const item = await itemRow(tx, workspaceId, entityId, evidenceId, true);
    if (item.isOnLegalHold) {
      throw new ValidationError('This evidence is on legal hold: its files cannot be deleted');
    }
    const {retention} = (await evidenceViews(tx, workspaceId, entityId, now, [evidenceId])).evidence[0];
    if (retention.measures.length === 0) {
      throw new ValidationError('This evidence has never been linked to a control, so no retention period covers it: its files are kept');
    }
    if (retention.unset.length > 0) {
      throw new ValidationError(`Set how long evidence is kept for ${retention.unset.join(' and ')} first: until then its files are kept`);
    }
    const today = todayIn(entity.timeZone, now);
    if (retention.keptUntil !== null && retention.keptUntil >= today) {
      throw new ValidationError(`Its files are kept until ${retention.keptUntil}: they can be deleted after that`);
    }
    const deleted = await tx
      .update(evidenceVersions)
      .set({bytes: null, filesDeletedAt: now})
      .where(and(eq(evidenceVersions.evidenceId, evidenceId), eq(evidenceVersions.kind, EVIDENCE_KIND.file), isNull(evidenceVersions.filesDeletedAt)))
      .returning({id: evidenceVersions.id});
    if (deleted.length === 0) {
      throw new ValidationError('This evidence has no stored files left to delete');
    }
    await tx.update(evidenceItems).set({archivedAt: item.archivedAt ?? now, updatedAt: now}).where(eq(evidenceItems.id, evidenceId));
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.evidenceFilesDeleted, subjectId: evidenceId, toValue: String(deleted.length)}, actor, now);
  });
  return getEvidence(db, workspaceId, entityId, evidenceId, now);
}

/** Why a version's file cannot be downloaded, or null when it can. */
function notDownloadable(version: VersionRow): string | null {
  if (version.kind !== EVIDENCE_KIND.file) {
    return 'This version is a link, not a stored file';
  }
  if (version.filesDeletedAt) {
    return 'The files of this evidence were deleted';
  }
  if (version.scanStatus === SCAN_STATUS.infected) {
    return 'This file failed the malware scan: it is quarantined and can never be downloaded';
  }
  if (version.scanStatus !== SCAN_STATUS.clean) {
    return 'This file is waiting for its malware scan: it cannot be downloaded until the scan is clean';
  }
  return null;
}

export type DownloadLink = {url: string; expiresAt: Date; version: number};

/**
 * AC4, AC8: anyone with a role on the entity asks for a link to download one version's file (the current one unless
 * `version` says): only a clean file whose bytes are kept. The link works once, for EVIDENCE_DOWNLOAD_LINK_MS, for the
 * same person or key; only its hash is stored. Counted against the caller's download limit.
 */
export async function createDownloadLink(db: AppDatabase, workspaceId: string, entityId: string, evidenceId: string, input: {version?: unknown}, actor: Actor, now = new Date()): Promise<DownloadLink & {token: string}> {
  if (!actor.userId && !actor.keyId) {
    throw new ForbiddenError('A download link is for a signed-in person or an API key');
  }
  await itemRow(db, workspaceId, entityId, evidenceId, false);
  const versions = await versionsOf(db, workspaceId, [evidenceId]);
  const wanted = input.version === undefined ? versions[0] : versions.find((row) => row.version === input.version);
  if (!wanted) {
    throw new NotFoundError('That version of the evidence was not found');
  }
  const reason = notDownloadable(wanted);
  if (reason) {
    throw new ValidationError(reason);
  }
  assertWithinRate(allowDownload, actor, DOWNLOADS);
  const token = randomBytes(TOKEN_BYTES).toString('hex');
  const expiresAt = new Date(now.getTime() + EVIDENCE_DOWNLOAD_LINK_MS);
  await db.insert(evidenceDownloadLinks).values({
    id: newId(),
    workspaceId,
    entityId,
    versionId: wanted.id,
    tokenHash: sha256Hex(token),
    userId: actor.userId ?? null,
    keyId: actor.userId ? null : actor.keyId,
    expiresAt,
    createdAt: now,
  });
  const url = `${API_ROUTES.cimaEntities}/${entityId}/${API_SUB_ROUTE.evidenceDownloads}/${token}`;
  return {token, url, expiresAt, version: wanted.version};
}

/**
 * AC4: the file behind a download link, once, for the person or key that asked for it, while the link lasts and the file
 * is still clean and kept; an audit event records the download. Any other link reads as not found.
 */
export async function downloadEvidence(db: AppDatabase, workspaceId: string, entityId: string, token: string, actor: Actor, now = new Date()): Promise<{fileName: string; bytes: Uint8Array}> {
  return db.transaction(async (tx) => {
    const holder = actor.userId ? eq(evidenceDownloadLinks.userId, actor.userId) : actor.keyId ? eq(evidenceDownloadLinks.keyId, actor.keyId) : undefined;
    const [link] = holder
      ? await tx
          .update(evidenceDownloadLinks)
          .set({usedAt: now})
          .where(
            and(
              eq(evidenceDownloadLinks.workspaceId, workspaceId),
              eq(evidenceDownloadLinks.entityId, entityId),
              eq(evidenceDownloadLinks.tokenHash, sha256Hex(token)),
              holder,
              isNull(evidenceDownloadLinks.usedAt),
              gt(evidenceDownloadLinks.expiresAt, now),
            ),
          )
          .returning({versionId: evidenceDownloadLinks.versionId})
      : [];
    if (!link) {
      throw new NotFoundError(DOWNLOAD_NOT_FOUND);
    }
    const [version] = await tx.select().from(evidenceVersions).where(eq(evidenceVersions.id, link.versionId));
    const reason = notDownloadable(version);
    if (reason || !version.bytes || !version.fileName) {
      throw new ValidationError(reason ?? 'The file of this evidence is not stored');
    }
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.evidenceDownloaded, subjectId: version.evidenceId, toValue: String(version.version)}, actor, now);
    return {fileName: version.fileName, bytes: version.bytes};
  });
}

/** [106] An evidence file an inspection bundle names: its record, version, file name and checksum. */
export type EvidenceFileFacts = {evidenceId: string; version: number; fileName: string; sha256: string};
/** [106] An evidence file in the inspection bundle, with its bytes. */
export type BundledEvidenceFile = EvidenceFileFacts & {bytes: Uint8Array};
/**
 * [106] What a bundle carries of the evidence: the files, those past its size limit (`leftOut`, to download from the
 * vault), those a snapshot cites whose bytes are no longer kept (`notHeld`), and those a snapshot cites that were not
 * usable when it was made (`notUsable`: waiting for a scan, quarantined, or archived); the last two are named by their
 * recorded SHA-256, never attached.
 */
export type BundledEvidence = {files: BundledEvidenceFile[]; leftOut: EvidenceFileFacts[]; notHeld: EvidenceFileFacts[]; notUsable: EvidenceFileFacts[]};
/** [106] An evidence version a snapshot cites, and whether it was usable (a clean file kept, not archived) when made. */
export type CitedVersion = {id: string; isUsable: boolean};
/** [106] A bundle with no evidence: a redacted one. */
export const NO_BUNDLED_EVIDENCE: BundledEvidence = {files: [], leftOut: [], notHeld: [], notUsable: []};

/** The facts a bundle names a file version by; null for a version that is not a file (a link). */
function fileFacts(version: VersionRow): EvidenceFileFacts | null {
  return version.fileName && version.sha256 ? {evidenceId: version.evidenceId, version: version.version, fileName: version.fileName, sha256: version.sha256} : null;
}

/** The bytes of these file versions, in order, up to `maxBytes` in all; never a file waiting for its scan or quarantined. */
async function bundledFiles(db: AppDatabase, versions: VersionRow[], maxBytes: number): Promise<BundledEvidence> {
  const bundled: BundledEvidence = {files: [], leftOut: [], notHeld: [], notUsable: []};
  let total = 0;
  for (const version of versions) {
    const described = fileFacts(version);
    if (!described) {
      continue;
    }
    if (notDownloadable(version)) {
      bundled.notHeld.push(described);
      continue;
    }
    if (total + (version.sizeBytes ?? 0) > maxBytes) {
      bundled.leftOut.push(described);
      continue;
    }
    const [stored] = await db.select({bytes: evidenceVersions.bytes}).from(evidenceVersions).where(eq(evidenceVersions.id, version.id));
    if (stored?.bytes) {
      bundled.files.push({...described, bytes: stored.bytes});
      total += stored.bytes.length;
    } else {
      bundled.notHeld.push(described);
    }
  }
  return bundled;
}

/**
 * [106] The files the bundle of the current state carries: the current version of each evidence record of the entity
 * that is not archived, only a clean file whose bytes are kept (never one waiting for its scan or quarantined), oldest
 * record first, up to `maxBytes` in all. The files past it are named in `leftOut`, to download from the vault.
 */
export async function bundleEvidenceFiles(db: AppDatabase, workspaceId: string, entityId: string, maxBytes: number): Promise<BundledEvidence> {
  const items = await db
    .select({id: evidenceItems.id})
    .from(evidenceItems)
    .where(and(eq(evidenceItems.workspaceId, workspaceId), eq(evidenceItems.entityId, entityId), isNull(evidenceItems.archivedAt)))
    .orderBy(asc(evidenceItems.createdAt), asc(evidenceItems.id));
  const versions = await versionsOf(db, workspaceId, items.map((item) => item.id));
  const current = items.flatMap((item) => versions.find((version) => version.evidenceId === item.id) ?? []).filter((version) => !notDownloadable(version));
  return bundledFiles(db, current, maxBytes);
}

/**
 * [106] The files of the evidence versions a snapshot cites, oldest first, up to `maxBytes` in all: exactly those
 * versions, never a later one, and only those usable when the snapshot was made. The others are named in `notUsable`;
 * a usable one whose bytes are no longer kept (deleted past retention) is named in `notHeld`.
 */
export async function evidenceVersionFiles(db: AppDatabase, workspaceId: string, cited: CitedVersion[], maxBytes: number): Promise<BundledEvidence> {
  if (cited.length === 0) {
    return NO_BUNDLED_EVIDENCE;
  }
  const usable = new Set(cited.filter((version) => version.isUsable).map((version) => version.id));
  const versions = await db
    .select(VERSION_COLUMNS)
    .from(evidenceVersions)
    .where(and(eq(evidenceVersions.workspaceId, workspaceId), inArray(evidenceVersions.id, cited.map((version) => version.id))))
    .orderBy(asc(evidenceVersions.createdAt), asc(evidenceVersions.id));
  const bundled = await bundledFiles(db, versions.filter((version) => usable.has(version.id)), maxBytes);
  return {...bundled, notUsable: versions.filter((version) => !usable.has(version.id)).flatMap((version) => fileFacts(version) ?? [])};
}

export type ScanRun = {isScannerSetUp: boolean; scanned: number; clean: number; infected: number; failed: number; waiting: number};

/**
 * C5: scans the entity's files still waiting (EVIDENCE_SCAN_BATCH at a time; only one record's with `evidenceId`, as
 * right after an upload), outside any transaction, and records each verdict once (System, an audit event). A scan that fails leaves the file waiting. With no scanner set up, nothing is
 * scanned and every file keeps waiting: none is ever downloadable unscanned.
 */
export async function scanPendingEvidence(db: AppDatabase, workspaceId: string, entityId: string, scanner: Scanner | null, evidenceId?: string, now = new Date()): Promise<ScanRun> {
  const waiting = and(
    eq(evidenceVersions.workspaceId, workspaceId),
    eq(evidenceVersions.entityId, entityId),
    eq(evidenceVersions.scanStatus, SCAN_STATUS.pending),
    isNotNull(evidenceVersions.bytes),
    ...(evidenceId ? [eq(evidenceVersions.evidenceId, evidenceId)] : []),
  );
  const run: ScanRun = {isScannerSetUp: scanner !== null, scanned: 0, clean: 0, infected: 0, failed: 0, waiting: 0};
  if (scanner) {
    const pending = await db.select({id: evidenceVersions.id, evidenceId: evidenceVersions.evidenceId, bytes: evidenceVersions.bytes}).from(evidenceVersions).where(waiting).orderBy(asc(evidenceVersions.createdAt)).limit(EVIDENCE_SCAN_BATCH);
    for (const file of pending) {
      try {
        const verdict = await scanner(file.bytes!);
        const status = verdict.isClean ? SCAN_STATUS.clean : SCAN_STATUS.infected;
        const recorded = await recordVerdict(db, workspaceId, file, status, verdict.isClean ? null : verdict.signature, now);
        run.scanned += recorded ? 1 : 0;
        run[status] += recorded ? 1 : 0;
      } catch (error) {
        run.failed += 1;
        console.error('Evidence scan failed', {versionId: file.id, name: (error as Error | undefined)?.name});
      }
    }
  }
  run.waiting = (await db.select({id: evidenceVersions.id}).from(evidenceVersions).where(waiting)).length;
  return run;
}

/** Stores a scan's verdict on a file still waiting (once), with its audit event; false when another scan got there first. */
async function recordVerdict(db: AppDatabase, workspaceId: string, file: {id: string; evidenceId: string}, status: typeof SCAN_STATUS.clean | typeof SCAN_STATUS.infected, signature: string | null, now: Date): Promise<boolean> {
  return db.transaction(async (tx) => {
    const updated = await tx
      .update(evidenceVersions)
      .set({scanStatus: status, scannedAt: now, scanSignature: signature})
      .where(and(eq(evidenceVersions.id, file.id), eq(evidenceVersions.scanStatus, SCAN_STATUS.pending)))
      .returning({version: evidenceVersions.version});
    if (updated.length === 0) {
      return false;
    }
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.evidenceScanned, subjectId: file.evidenceId, toValue: status, note: `version ${updated[0].version}`}, SYSTEM_ACTOR, now);
    return true;
  });
}

/**
 * AC7: the compliance owner (or an Admin), signed in, sets how many months the entity keeps evidence for one measure
 * after it expires. No period is assumed for any measure (C9). The same period again changes nothing.
 */
export async function setRetention(db: AppDatabase, workspaceId: string, entityId: string, input: {measure?: unknown; retentionMonths?: unknown}, actor: Actor, caller: EntityCaller, now = new Date()): Promise<RetentionView[]> {
  const setter = person(actor);
  const measure = RETENTION_MEASURES.find((value) => value === input.measure);
  if (!measure) {
    throw new ValidationError(`measure must be one of: ${RETENTION_MEASURES.join(', ')}`);
  }
  const months = input.retentionMonths;
  if (typeof months !== 'number' || !Number.isInteger(months) || months < 1 || months > RETENTION_MONTHS_MAX) {
    throw new ValidationError(`retentionMonths must be whole months from 1 to ${RETENTION_MONTHS_MAX} (${RETENTION_MONTHS_MAX / MONTHS_PER_YEAR} years)`);
  }
  await db.transaction(async (tx) => {
    await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.manage);
    const [current] = await tx.select().from(evidenceRetention).where(and(eq(evidenceRetention.entityId, entityId), eq(evidenceRetention.measure, measure))).for('update');
    if (current?.retentionMonths === months) {
      return;
    }
    if (current) {
      await tx.update(evidenceRetention).set({retentionMonths: months, setByUserId: setter.userId, setByName: setter.name, updatedAt: now}).where(eq(evidenceRetention.id, current.id));
    } else {
      await tx.insert(evidenceRetention).values({id: newId(), workspaceId, entityId, measure, retentionMonths: months, setByUserId: setter.userId, setByName: setter.name, createdAt: now, updatedAt: now});
    }
    await recordEvent(
      tx,
      workspaceId,
      {action: AUDIT_ACTION.evidenceRetentionChanged, subjectKind: AUDIT_SUBJECT.legalEntity, subjectId: entityId, note: measure, fromValue: current ? String(current.retentionMonths) : null, toValue: String(months)},
      actor,
      now,
    );
  });
  return listRetention(db, workspaceId, entityId);
}
