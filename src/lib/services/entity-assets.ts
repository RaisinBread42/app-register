import {and, asc, eq, inArray, isNotNull, isNull, or, sql} from 'drizzle-orm';
import {
  APP_CRITICALITY,
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  ASSET_CSV_COLUMN,
  ASSET_CSV_COLUMNS,
  ASSET_EVIDENCE_MAX,
  ASSET_GAP,
  ASSET_IMPORT_ACCEPT_SEPARATOR,
  ASSET_LIFECYCLES,
  BUSINESS_FUNCTION_MAX_LENGTH,
  DATA_CLASSIFICATIONS,
  ENTITY_ACTION,
  EVIDENCE_LABEL_MAX_LENGTH,
  IMPORT_ROW_ACTION,
  INVENTORY_TEXT_MAX_LENGTH,
  ORPHAN_REASON,
  PERSON_STATUS,
  RECOVERY_HOURS_MAX,
  ASSET_LINK_MAX_LENGTH,
  type AppCriticality,
  type AppKind,
  type AssetGap,
  type AssetLifecycle,
  type AuditAction,
  type DataClassification,
  type OrphanReason,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {appRelationships, apps, auditEvents, entityAssetEvidence, entityAssets, legalEntities, people} from '@/lib/db/schema';
import {sha256Hex} from '@/lib/hash';
import {todayIso} from '@/lib/notice-alerts';
import {actorColumns, type Actor} from './actor';
import {lockAppImports, onDuplicateOf, plan, summary, writePlannedRows, type FileValues, type ImportPlan, type PlannedRow} from './app-csv';
import type {ImportSummary} from './dependency-import';
import {NotFoundError, ValidationError, isUniqueViolation} from './errors';
import {assertEntityAccess, type EntityCaller} from './legal-entities';
import {appsRoom, getPlanUsage} from './plans';
import {optionalDate, optionalLine, optionalWebUrl, requiredText} from './validation';

/**
 * [96] A legal entity's asset register (spec F02, T02): applications of the register linked to the entity, with the
 * CIMA facts the entity records about each. The application itself (its owner, criticality, environments, hosting and
 * dependencies) stays in the register and is changed there, never here. A fact nobody has recorded is null and shows
 * as a gap. A link is removed, never deleted, and stays when its application is archived, so a report that named the
 * asset can still be traced. Every function here is called behind the entity role check (`handle()`); every write
 * makes it again inside its own transaction.
 */

export type AssetFacts = {
  businessFunction: string | null;
  lifecycle: AssetLifecycle | null;
  dataClassification: DataClassification | null;
  rtoHours: number | null;
  rpoHours: number | null;
  lastReviewedOn: string | null;
  inventorySystem: string | null;
  inventoryRef: string | null;
  inventoryUrl: string | null;
};

export type AssetEvidenceView = {id: string; url: string; label: string; createdAt: Date};

export type EntityAssetView = AssetFacts & {
  id: string;
  /** The register's application, as the entity sees it: the owner by name only. */
  app: {id: string; name: string; kind: AppKind; criticality: AppCriticality | null; ownerName: string; isOwnerActive: boolean; archivedAt: Date | null};
  evidence: AssetEvidenceView[];
  /** What the asset still lacks; an unknown value is a gap, never a pass. */
  gaps: AssetGap[];
  createdAt: Date;
  updatedAt: Date;
  removedAt: Date | null;
};

export type OrphanView = {app: {id: string; name: string; kind: AppKind; archivedAt: Date | null}; reasons: OrphanReason[]};

export type EntityAssetRegister = {assets: EntityAssetView[]; orphans: OrphanView[]};

type FactsInput = Partial<Record<keyof AssetFacts, unknown>>;

const ASSET_NOT_FOUND = 'Asset not found';
const APP_NOT_FOUND = 'Application not found';
const IN_WRITE = {isLocked: true};
const FACT_KEYS = ['businessFunction', 'lifecycle', 'dataClassification', 'rtoHours', 'rpoHours', 'lastReviewedOn', 'inventorySystem', 'inventoryRef', 'inventoryUrl'] as const satisfies readonly (keyof AssetFacts)[];
/** Each fact's CSV column. */
const FACT_COLUMN: Record<keyof AssetFacts, (typeof ASSET_CSV_COLUMNS)[number]> = {
  businessFunction: ASSET_CSV_COLUMN.businessFunction,
  lifecycle: ASSET_CSV_COLUMN.lifecycle,
  dataClassification: ASSET_CSV_COLUMN.dataClassification,
  rtoHours: ASSET_CSV_COLUMN.rtoHours,
  rpoHours: ASSET_CSV_COLUMN.rpoHours,
  lastReviewedOn: ASSET_CSV_COLUMN.lastReviewedOn,
  inventorySystem: ASSET_CSV_COLUMN.inventorySystem,
  inventoryRef: ASSET_CSV_COLUMN.inventoryRef,
  inventoryUrl: ASSET_CSV_COLUMN.inventoryUrl,
};
const WHOLE_HOURS = /^\d+$/;

function oneOfOrNull<T extends string>(value: unknown, allowed: readonly T[], label: string): T | null {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new ValidationError(`${label} must be one of: ${allowed.join(', ')}`);
  }
  return value as T;
}

/** Whole hours from 0 to a year, as a number or as digits (a CSV cell). */
function optionalHours(value: unknown, label: string): number | null {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  const hours = typeof value === 'string' && WHOLE_HOURS.test(value.trim()) ? Number(value.trim()) : value;
  if (typeof hours !== 'number' || !Number.isInteger(hours) || hours < 0 || hours > RECOVERY_HOURS_MAX) {
    throw new ValidationError(`${label} must be whole hours from 0 to ${RECOVERY_HOURS_MAX}`);
  }
  return hours;
}

const FACT_CHECK: Record<keyof AssetFacts, (value: unknown) => AssetFacts[keyof AssetFacts]> = {
  businessFunction: (value) => optionalLine(value, 'business function', BUSINESS_FUNCTION_MAX_LENGTH),
  lifecycle: (value) => oneOfOrNull(value, ASSET_LIFECYCLES, 'lifecycle'),
  dataClassification: (value) => oneOfOrNull(value, DATA_CLASSIFICATIONS, 'data classification'),
  rtoHours: (value) => optionalHours(value, 'RTO'),
  rpoHours: (value) => optionalHours(value, 'RPO'),
  lastReviewedOn: (value) => optionalDate(value, 'last review date'),
  inventorySystem: (value) => optionalLine(value, 'inventory system', INVENTORY_TEXT_MAX_LENGTH),
  inventoryRef: (value) => optionalLine(value, 'inventory id', INVENTORY_TEXT_MAX_LENGTH),
  inventoryUrl: (value) => optionalWebUrl(value, 'inventory link', ASSET_LINK_MAX_LENGTH),
};

/** The facts sent, checked; a fact left out (undefined) is left out of the answer, so a change keeps it. */
export function checkFacts(input: FactsInput): Partial<AssetFacts> {
  const facts: Partial<AssetFacts> = {};
  for (const key of FACT_KEYS) {
    if (input[key] !== undefined) {
      Object.assign(facts, {[key]: FACT_CHECK[key](input[key])});
    }
  }
  return facts;
}

/** The gaps of one asset: unknown criticality, an owner who has left, and a critical asset without both recovery objectives. */
export function assetGaps(asset: {criticality: AppCriticality | null; isOwnerActive: boolean; rtoHours: number | null; rpoHours: number | null}): AssetGap[] {
  const gaps: [boolean, AssetGap][] = [
    [asset.criticality === null, ASSET_GAP.criticality],
    [!asset.isOwnerActive, ASSET_GAP.owner],
    [asset.criticality === APP_CRITICALITY.critical && (asset.rtoHours === null || asset.rpoHours === null), ASSET_GAP.recoveryObjective],
  ];
  return gaps.filter(([isGap]) => isGap).map(([, gap]) => gap);
}

function selectAssets(db: AppDatabase) {
  return db
    .select({
      asset: entityAssets,
      app: {id: apps.id, name: apps.name, kind: apps.kind, criticality: apps.criticality, archivedAt: apps.archivedAt},
      owner: {name: people.name, status: people.status},
    })
    .from(entityAssets)
    .innerJoin(apps, and(eq(apps.id, entityAssets.appId), eq(apps.workspaceId, entityAssets.workspaceId)))
    .innerJoin(people, and(eq(people.id, apps.ownerId), eq(people.workspaceId, apps.workspaceId)));
}

type AssetRow = Awaited<ReturnType<ReturnType<typeof selectAssets>['where']>>[number];

async function assetViews(db: AppDatabase, rows: AssetRow[]): Promise<EntityAssetView[]> {
  const ids = rows.map((row) => row.asset.id);
  const evidence = ids.length === 0 ? [] : await db.select().from(entityAssetEvidence).where(inArray(entityAssetEvidence.assetId, ids)).orderBy(asc(entityAssetEvidence.createdAt), asc(entityAssetEvidence.id));
  return rows.map(({asset, app, owner}) => {
    const isOwnerActive = owner.status === PERSON_STATUS.active;
    const criticality = app.criticality as AppCriticality | null;
    return {
      id: asset.id,
      ...Object.fromEntries(FACT_KEYS.map((key) => [key, asset[key]])) as AssetFacts,
      app: {id: app.id, name: app.name, kind: app.kind as AppKind, criticality, ownerName: owner.name, isOwnerActive, archivedAt: app.archivedAt},
      evidence: evidence.filter((link) => link.assetId === asset.id).map(({id, url, label, createdAt}) => ({id, url, label, createdAt})),
      gaps: assetGaps({criticality, isOwnerActive, rtoHours: asset.rtoHours, rpoHours: asset.rpoHours}),
      createdAt: asset.createdAt,
      updatedAt: asset.updatedAt,
      removedAt: asset.removedAt,
    };
  });
}

/** One asset of the entity, removed or not; a 404 for an id of another entity or workspace. */
export async function getEntityAsset(db: AppDatabase, workspaceId: string, assetId: string, entityId?: string): Promise<EntityAssetView> {
  const rows = isUuid(assetId)
    ? await selectAssets(db).where(and(eq(entityAssets.workspaceId, workspaceId), eq(entityAssets.id, assetId), entityId ? eq(entityAssets.entityId, entityId) : undefined))
    : [];
  if (rows.length === 0) {
    throw new NotFoundError(ASSET_NOT_FOUND);
  }
  return (await assetViews(db, rows))[0];
}

/**
 * The entity's asset register (AC4, AC5): its linked assets, archived applications last (kept for the reports that
 * named them), and the orphans: its assets whose owner has left or that relate to an archived item, and the
 * workspace's active applications linked to no active entity. Another entity is never named.
 */
export async function listEntityAssets(db: AppDatabase, workspaceId: string, entityId: string): Promise<EntityAssetRegister> {
  const rows = await selectAssets(db)
    .where(and(eq(entityAssets.workspaceId, workspaceId), eq(entityAssets.entityId, entityId), isNull(entityAssets.removedAt)))
    .orderBy(sql`${apps.archivedAt} is not null`, asc(sql`lower(${apps.name})`), asc(entityAssets.id));
  const assets = await assetViews(db, rows);
  return {assets, orphans: await orphans(db, workspaceId, assets)};
}

async function orphans(db: AppDatabase, workspaceId: string, assets: EntityAssetView[]): Promise<OrphanView[]> {
  const active = assets.filter((asset) => asset.app.archivedAt === null);
  const reasons = new Map<string, {app: OrphanView['app']; reasons: OrphanReason[]}>();
  const add = (app: OrphanView['app'], reason: OrphanReason) => {
    const entry = reasons.get(app.id) ?? {app, reasons: []};
    entry.reasons.push(reason);
    reasons.set(app.id, entry);
  };
  const appOf = (asset: EntityAssetView) => ({id: asset.app.id, name: asset.app.name, kind: asset.app.kind, archivedAt: asset.app.archivedAt});
  for (const asset of active.filter((item) => !item.app.isOwnerActive)) {
    add(appOf(asset), ORPHAN_REASON.noOwner);
  }
  const ours = active.map((asset) => asset.app.id);
  if (ours.length > 0) {
    const archived = () => db.select({id: apps.id}).from(apps).where(and(eq(apps.workspaceId, workspaceId), isNotNull(apps.archivedAt)));
    const related = await db
      .select({appId: appRelationships.appId, targetAppId: appRelationships.targetAppId})
      .from(appRelationships)
      .where(
        and(
          eq(appRelationships.workspaceId, workspaceId),
          isNull(appRelationships.removedAt),
          or(and(inArray(appRelationships.appId, ours), inArray(appRelationships.targetAppId, archived())), and(inArray(appRelationships.targetAppId, ours), inArray(appRelationships.appId, archived()))),
        ),
      );
    const flagged = new Set(related.flatMap((row) => [row.appId, row.targetAppId]).filter((id): id is string => id !== null && ours.includes(id)));
    for (const asset of active.filter((item) => flagged.has(item.app.id))) {
      add(appOf(asset), ORPHAN_REASON.archivedRelationship);
    }
  }
  const unlinked = await db
    .select({id: apps.id, name: apps.name, kind: apps.kind, archivedAt: apps.archivedAt})
    .from(apps)
    .where(
      and(
        eq(apps.workspaceId, workspaceId),
        isNull(apps.archivedAt),
        sql`not exists (select 1 from ${entityAssets} inner join ${legalEntities} on ${legalEntities.id} = ${entityAssets.entityId}
          where ${entityAssets.appId} = ${apps.id} and ${entityAssets.removedAt} is null and ${legalEntities.archivedAt} is null)`,
      ),
    )
    .orderBy(asc(sql`lower(${apps.name})`), asc(apps.id));
  for (const app of unlinked) {
    add({...app, kind: app.kind as AppKind}, ORPHAN_REASON.noEntity);
  }
  return [...reasons.values()];
}

/** Writes need the entity's record role again inside the transaction, and an entity that is not archived. */
async function assertWritable(tx: AppDatabase, workspaceId: string, entityId: string, caller: EntityCaller): Promise<void> {
  await assertEntityAccess(tx, workspaceId, entityId, caller, ENTITY_ACTION.record, IN_WRITE);
  const [entity] = await tx.select({archivedAt: legalEntities.archivedAt}).from(legalEntities).where(and(eq(legalEntities.workspaceId, workspaceId), eq(legalEntities.id, entityId)));
  if (entity?.archivedAt) {
    throw new ValidationError('This legal entity is archived: its assets can no longer be changed');
  }
}

/**
 * An audit event about the entity's asset register: the subject is the entity, so its events stay behind the entity's
 * role check (CIMA_AUDIT_SUBJECTS). The note names facts changed or counts, never a name, an email or a value typed.
 */
async function recordEvent(tx: AppDatabase, workspaceId: string, entityId: string, event: {action: AuditAction; fromValue?: string; toValue?: string; note?: string}, actor: Actor, now: Date): Promise<void> {
  await tx.insert(auditEvents).values({
    id: newId(),
    workspaceId,
    occurredAt: now,
    ...actorColumns(actor),
    action: event.action,
    subjectKind: AUDIT_SUBJECT.legalEntity,
    subjectId: entityId,
    fromValue: event.fromValue ?? null,
    toValue: event.toValue ?? null,
    note: event.note ?? null,
  });
}

/** Links the application to the entity with these facts, or changes the facts of its active link; returns the asset's id. */
async function upsertLink(tx: AppDatabase, workspaceId: string, entityId: string, appId: string, facts: Partial<AssetFacts>, now: Date): Promise<{id: string; isNew: boolean; changed: string[]}> {
  const [existing] = await tx
    .select()
    .from(entityAssets)
    .where(and(eq(entityAssets.entityId, entityId), eq(entityAssets.appId, appId), isNull(entityAssets.removedAt)))
    .for('update');
  if (existing) {
    const changed = FACT_KEYS.filter((key) => facts[key] !== undefined && facts[key] !== existing[key]);
    if (changed.length > 0) {
      await tx.update(entityAssets).set({...facts, updatedAt: now}).where(eq(entityAssets.id, existing.id));
    }
    return {id: existing.id, isNew: false, changed};
  }
  const id = newId();
  await tx.insert(entityAssets).values({id, workspaceId, entityId, appId, ...facts, createdAt: now, updatedAt: now});
  return {id, isNew: true, changed: []};
}

/** Links an application of the register (`appId`), with any facts sent (AC1). Linking one already linked is a 400. */
export async function linkEntityAsset(db: AppDatabase, workspaceId: string, entityId: string, input: FactsInput & {appId?: unknown}, actor: Actor, caller: EntityCaller, now = new Date()): Promise<EntityAssetView> {
  const appId = requiredText(input.appId, 'appId');
  const facts = checkFacts(input);
  let id = '';
  try {
    await db.transaction(async (tx) => {
      await assertWritable(tx, workspaceId, entityId, caller);
      const [app] = isUuid(appId) ? await tx.select({archivedAt: apps.archivedAt}).from(apps).where(and(eq(apps.workspaceId, workspaceId), eq(apps.id, appId))) : [];
      if (!app || app.archivedAt) {
        throw new ValidationError(app ? 'This application is archived: unarchive it to link it' : APP_NOT_FOUND);
      }
      const [linked] = await tx.select({id: entityAssets.id}).from(entityAssets).where(and(eq(entityAssets.entityId, entityId), eq(entityAssets.appId, appId), isNull(entityAssets.removedAt)));
      if (linked) {
        throw new ValidationError('This application is already an asset of this entity');
      }
      id = (await upsertLink(tx, workspaceId, entityId, appId, facts, now)).id;
      await recordEvent(tx, workspaceId, entityId, {action: AUDIT_ACTION.entityAssetLinked, toValue: id}, actor, now);
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ValidationError('This application is already an asset of this entity');
    }
    throw error;
  }
  return getEntityAsset(db, workspaceId, id, entityId);
}

async function activeAsset(tx: AppDatabase, entityId: string, assetId: string) {
  const [asset] = isUuid(assetId)
    ? await tx.select().from(entityAssets).where(and(eq(entityAssets.entityId, entityId), eq(entityAssets.id, assetId))).for('update')
    : [];
  if (!asset) {
    throw new NotFoundError(ASSET_NOT_FOUND);
  }
  if (asset.removedAt) {
    throw new ValidationError('This asset was removed from the entity');
  }
  return asset;
}

/** Changes the facts sent (AC1); a fact left out keeps its value. */
export async function updateEntityAsset(db: AppDatabase, workspaceId: string, entityId: string, assetId: string, input: FactsInput, actor: Actor, caller: EntityCaller, now = new Date()): Promise<EntityAssetView> {
  const facts = checkFacts(input);
  await db.transaction(async (tx) => {
    await assertWritable(tx, workspaceId, entityId, caller);
    const asset = await activeAsset(tx, entityId, assetId);
    const {changed} = await upsertLink(tx, workspaceId, entityId, asset.appId, facts, now);
    // Sending what is already there records nothing.
    if (changed.length > 0) {
      await recordEvent(tx, workspaceId, entityId, {action: AUDIT_ACTION.entityAssetChanged, toValue: assetId, note: changed.join(', ')}, actor, now);
    }
  });
  return getEntityAsset(db, workspaceId, assetId, entityId);
}

/** Removes the asset from the entity: the link stays as history, the application stays in the register. */
export async function removeEntityAsset(db: AppDatabase, workspaceId: string, entityId: string, assetId: string, actor: Actor, caller: EntityCaller, now = new Date()): Promise<EntityAssetView> {
  await db.transaction(async (tx) => {
    await assertWritable(tx, workspaceId, entityId, caller);
    await activeAsset(tx, entityId, assetId);
    await tx.update(entityAssets).set({removedAt: now, updatedAt: now}).where(eq(entityAssets.id, assetId));
    await recordEvent(tx, workspaceId, entityId, {action: AUDIT_ACTION.entityAssetRemoved, fromValue: assetId}, actor, now);
  });
  return getEntityAsset(db, workspaceId, assetId, entityId);
}

/** Adds a link to evidence about the asset (AC1): an http(s) address and what it shows. */
export async function addAssetEvidence(db: AppDatabase, workspaceId: string, entityId: string, assetId: string, input: {url?: unknown; label?: unknown}, actor: Actor, caller: EntityCaller, now = new Date()): Promise<EntityAssetView> {
  const url = optionalWebUrl(input.url, 'evidence link', ASSET_LINK_MAX_LENGTH);
  if (!url) {
    throw new ValidationError('The evidence link is required');
  }
  const label = optionalLine(input.label, 'evidence label', EVIDENCE_LABEL_MAX_LENGTH);
  if (!label) {
    throw new ValidationError('Say what the evidence shows');
  }
  await db.transaction(async (tx) => {
    await assertWritable(tx, workspaceId, entityId, caller);
    await activeAsset(tx, entityId, assetId);
    const [{count}] = await tx.select({count: sql<number>`count(*)::int`}).from(entityAssetEvidence).where(eq(entityAssetEvidence.assetId, assetId));
    if (count >= ASSET_EVIDENCE_MAX) {
      throw new ValidationError(`An asset keeps at most ${ASSET_EVIDENCE_MAX} evidence links`);
    }
    await tx.insert(entityAssetEvidence).values({id: newId(), workspaceId, entityId, assetId, url, label, createdAt: now});
    await recordEvent(tx, workspaceId, entityId, {action: AUDIT_ACTION.entityAssetEvidenceAdded, toValue: assetId}, actor, now);
  });
  return getEntityAsset(db, workspaceId, assetId, entityId);
}

// The asset CSV import (AC2, AC3): the applications import's plan with the CIMA columns, and a commit of the accepted rows only.

type AssetRowPlan = PlannedRow & {facts: Partial<AssetFacts> | null};

/** The facts a row's CIMA columns give; a column the file leaves out is left out. */
function factsOf(values: FileValues): Partial<AssetFacts> {
  const input: FactsInput = {};
  for (const key of FACT_KEYS) {
    const value = values[FACT_COLUMN[key]];
    if (value !== undefined) {
      input[key] = value;
    }
  }
  return checkFacts(input);
}

async function assetPlan(db: AppDatabase, workspaceId: string, entityId: string, text: string, onDuplicate: string | null | undefined) {
  const current = await plan(db, workspaceId, text, onDuplicateOf(onDuplicate), ASSET_CSV_COLUMNS);
  const rows = current.rows.map((row): AssetRowPlan => {
    try {
      return {...row, facts: factsOf(row.values)};
    } catch (error) {
      if (!(error instanceof ValidationError)) {
        throw error;
      }
      return {...row, action: IMPORT_ROW_ACTION.error, errors: [...row.errors, error.message], input: null, facts: null};
    }
  });
  // The plan the commit must still be applying: the applications' plan, the entity and each row's facts.
  const planHash = sha256Hex(JSON.stringify({entityId, apps: current.planHash, facts: rows.map((row) => [row.line, row.action, row.facts])}));
  return {current: {...current, rows, planHash}, rows};
}

/** The dry run (AC3): what each row would do, with its errors, writing nothing. */
export async function planAssetImport(db: AppDatabase, workspaceId: string, entityId: string, text: string, onDuplicate: string | null | undefined): Promise<ImportPlan> {
  const {current} = await assetPlan(db, workspaceId, entityId, text, onDuplicate);
  return summary(current.rows, current.newPeople, current.planHash, appsRoom(await getPlanUsage(db, workspaceId)));
}

/** `2,5,9` as the lines it names; a 400 for anything else. */
export function acceptedLines(value: string | null | undefined): Set<number> {
  const parts = (value ?? '').split(ASSET_IMPORT_ACCEPT_SEPARATOR).map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0 || parts.some((part) => !WHOLE_HOURS.test(part))) {
    throw new ValidationError('Choose the rows to import: accept names their lines, such as 2,5,9');
  }
  return new Set(parts.map(Number));
}

/**
 * Saves the rows the person accepted that are valid (T02): creates or updates their applications as the applications
 * import does, then links each to the entity with its facts. A row with an error, or not accepted, writes nothing.
 * Refused when the file, the register or the entity's facts changed since the dry run. Importing the same file again
 * adds nothing: its applications are matched by name and supplier, and each is linked once.
 */
export async function commitAssetImport(
  tx: AppDatabase,
  workspaceId: string,
  entityId: string,
  text: string,
  options: {onDuplicate: string | null | undefined; planHash: string | null | undefined; accept: string | null | undefined},
  actor: Actor,
  caller: EntityCaller,
  now = new Date(),
): Promise<{counts: ImportSummary; appIds: string[]}> {
  const accepted = acceptedLines(options.accept);
  await lockAppImports(tx, workspaceId);
  await assertWritable(tx, workspaceId, entityId, caller);
  const {current, rows} = await assetPlan(tx, workspaceId, entityId, text, options.onDuplicate);
  if (!options.planHash || options.planHash !== current.planHash) {
    throw new ValidationError('The file or the register changed since the dry run: run the dry run again');
  }
  const chosen = rows.filter((row) => accepted.has(row.line) && row.action !== IMPORT_ROW_ACTION.error);
  if (chosen.length === 0) {
    throw new ValidationError('None of the accepted rows can be imported: accept at least one row without an error');
  }
  const written = await writePlannedRows(tx, workspaceId, current, chosen, actor, todayIso());
  let linked = 0;
  let changed = 0;
  for (const row of chosen) {
    const appId = written.get(row.line) ?? row.appId;
    if (appId) {
      const link = await upsertLink(tx, workspaceId, entityId, appId, row.facts ?? {}, now);
      linked += link.isNew ? 1 : 0;
      changed += link.changed.length > 0 ? 1 : 0;
    }
  }
  const added = chosen.filter((row) => row.action === IMPORT_ROW_ACTION.create).length;
  const updated = chosen.filter((row) => row.action === IMPORT_ROW_ACTION.update).length;
  // A repeat of the same file that changes nothing records nothing.
  if (added + updated + linked + changed > 0) {
    const note = `${added} added, ${updated} updated, ${linked} linked, ${changed} with changed facts`;
    await recordEvent(tx, workspaceId, entityId, {action: AUDIT_ACTION.entityAssetsImported, note}, actor, now);
  }
  return {counts: {added, updated, unchanged: rows.length - added - updated, removed: 0}, appIds: [...written.values()]};
}
