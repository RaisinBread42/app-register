import {and, asc, desc, eq, inArray, isNotNull, isNull, ne} from 'drizzle-orm';
import {
  APPLICABILITIES,
  APPLICABILITY,
  ASSESSMENT_CYCLE_STATE,
  ASSESSMENT_STATUS,
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  CONTROL_CADENCE,
  CONTROL_COVERAGE,
  CONTROL_RATIONALE_MAX_LENGTH,
  ENTITY_ACTION,
  PACK_CHANGE,
  PACK_KEYS,
  PACK_REVIEW_NOTE_MAX_LENGTH,
  PACK_STATUS,
  type Applicability,
  type AuditAction,
  type ControlCadence,
  type ControlCoverage,
  type ControlStatus,
  type EntityAction,
  type EvidenceState,
  type ObligationType,
  type PackChange,
  type PackKey,
  type PackStatus,
  type SourceClassification,
} from '@/lib/constants';
import {PACKS, type PackControlDefinition, type PackDefinition} from '@/lib/cima/packs';
import {todayIn} from '@/lib/contract-dates';
import {controlStatus, hasSourceMetadata, hasTests, readiness, type Readiness} from '@/lib/cima/readiness';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {auditEvents, cimaAssessmentAttestations, cimaAssessments, controlPacks, entityControls, legalEntities, memberships, packChanges, packControls, users} from '@/lib/db/schema';
import {actorColumns, type Actor} from './actor';
import {assessmentCycle} from './cima-assessment-cycle';
import {controlSignals, NO_SIGNALS, type ControlSignals, type LinkedEvidence, type LinkedFinding} from './cima-control-signals';
import {ForbiddenError, NotFoundError, ValidationError} from './errors';
import {assertEntityAccess, type EntityCaller} from './legal-entities';
import {atMost, optionalText} from './validation';

/**
 * [94] Control packs of a legal entity (spec F01, §4, §6, F13; C3, C4). A compliance owner or an Admin loads a pack
 * version (it starts unreviewed), reviews its source mapping with a note, then publishes it: the reviewer, the publisher
 * and the dates are kept, and only a signed-in person can do either, so no AI or script result approves itself. A
 * licence the instruments exclude never takes the pack on, and nothing is loaded because an entity is in Cayman.
 * Publishing supersedes the active version (kept, with its controls) and records a change report. An entity's decisions
 * on a control (applicability, rationale, owner) are kept by control reference, so they carry over to the next version.
 */

export type PackView = {
  id: string;
  packKey: PackKey;
  version: number;
  title: string;
  isPreview: boolean;
  status: PackStatus;
  controlCount: number;
  reviewedByName: string | null;
  reviewedAt: Date | null;
  reviewNote: string | null;
  publishedByName: string | null;
  publishedAt: Date | null;
  supersededAt: Date | null;
  changeSummary: string | null;
  changes: PackChangeView[];
  createdAt: Date;
};

/**
 * [94] T13: one row of a version's change report. [105] With its migration: the entity's decision on the control once
 * the version was published (null: still to decide), and whether an approved not-applicable rationale had to be
 * approved again because the clause changed.
 */
export type PackChangeView = {controlRef: string; change: PackChange; applicability: Applicability | null; isApprovalCleared: boolean};

export type ControlView = {
  id: string;
  packId: string;
  packVersion: number;
  isPreview: boolean;
  controlRef: string;
  sourceId: string;
  docTitle: string;
  docVersion: string;
  sourceUrl: string;
  retrievedOn: string | null;
  effectiveDate: string | null;
  clauseRef: string;
  clauseHeading: string;
  clauseText: string;
  classification: SourceClassification;
  obligationType: ObligationType;
  featureId: string;
  cadence: ControlCadence;
  cadenceBasis: string;
  requiredEvidence: string;
  coverage: ControlCoverage;
  applicability: Applicability;
  rationale: string | null;
  isRationaleApproved: boolean;
  /** Who decided applicability, so the screen can keep the approve action from them. */
  decidedByUserId: string | null;
  decidedByName: string | null;
  approvedByName: string | null;
  owner: {id: string; name: string} | null;
  /** [95] The best state of its evidence's current versions: none, or none usable, reads as missing, never as a pass. */
  evidence: EvidenceState;
  /** [95] The evidence records linked to it, and the open findings about it (any one makes it failed). */
  linkedEvidence: LinkedEvidence[];
  openFindings: LinkedFinding[];
  status: ControlStatus;
};

export type AvailablePackView = {key: PackKey; title: string; version: number; isPreview: boolean; isExcluded: boolean; exclusionNote: string; loadedVersion: number | null};

export type EntityControlsView = {packs: PackView[]; controls: ControlView[]; readiness: Readiness; available: AvailablePackView[]};

type PackRow = typeof controlPacks.$inferSelect;
type ControlRow = typeof packControls.$inferSelect;
type DecisionRow = typeof entityControls.$inferSelect;

const PACK_NOT_FOUND = 'Control pack not found';
const CONTROL_NOT_FOUND = 'Control not found';
const IN_WRITE = {isLocked: true};
/** The rationale a reviewed pack gives a clause that asks for nothing, as its approved not-applicable reason. */
export const NO_OBLIGATION_RATIONALE = 'The clause defines terms, sets scope or explains the instrument: it asks for no evidence.';

/** The signed-in person behind a review, publication or approval: an API key (a script) or nobody is refused. */
function person(actor: Actor): {userId: string; name: string} {
  if (!actor.userId) {
    throw new ForbiddenError('Only a person signed in to App Register can review, publish or approve: a script or an API key cannot');
  }
  return {userId: actor.userId, name: actor.name};
}

async function recordEvent(
  tx: AppDatabase,
  workspaceId: string,
  event: {action: AuditAction; subjectKind: typeof AUDIT_SUBJECT.controlPack | typeof AUDIT_SUBJECT.entityControl; subjectId: string; fromValue?: string | null; toValue?: string | null; note?: string | null},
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

/** The access check a write makes inside its transaction, and the entity row, locked; an archived entity cannot change. */
async function openEntity(tx: AppDatabase, workspaceId: string, entityId: string, caller: EntityCaller, action: EntityAction) {
  await assertEntityAccess(tx, workspaceId, entityId, caller, action, IN_WRITE);
  const [entity] = await tx
    .select()
    .from(legalEntities)
    .where(and(eq(legalEntities.workspaceId, workspaceId), eq(legalEntities.id, entityId)))
    .for('no key update');
  if (entity.archivedAt) {
    throw new ValidationError('This legal entity is archived: its controls can no longer be changed');
  }
  return entity;
}

/** Whether the definition is in effect a different control: its clause, source or mapping changed. */
function isChanged(before: ControlRow, after: ControlRow): boolean {
  const fields = ['docTitle', 'docVersion', 'sourceUrl', 'effectiveDate', 'clauseText', 'classification', 'featureId', 'cadence', 'cadenceBasis', 'requiredEvidence', 'coverage'] as const;
  return fields.some((field) => before[field] !== after[field]);
}

/** T01, T13: what a version changes against the one it replaces, by control reference. */
export function packDiff(before: ControlRow[], after: ControlRow[]): {controlRef: string; change: PackChange}[] {
  const old = new Map(before.map((control) => [control.controlRef, control]));
  const next = new Set(after.map((control) => control.controlRef));
  return [
    ...after.filter((control) => !old.has(control.controlRef)).map((control) => ({controlRef: control.controlRef, change: PACK_CHANGE.added})),
    ...after.filter((control) => old.has(control.controlRef) && isChanged(old.get(control.controlRef)!, control)).map((control) => ({controlRef: control.controlRef, change: PACK_CHANGE.changed})),
    ...before.filter((control) => !next.has(control.controlRef)).map((control) => ({controlRef: control.controlRef, change: PACK_CHANGE.removed})),
  ];
}

/** "First version: 118 controls", or "2 added, 1 changed, 1 removed", or that nothing changed. */
export function changeSummaryText(changes: {change: PackChange}[], controlCount: number, isFirst: boolean): string {
  if (isFirst) {
    return `First version: ${controlCount} controls`;
  }
  const count = (change: PackChange) => changes.filter((row) => row.change === change).length;
  const parts = [PACK_CHANGE.added, PACK_CHANGE.changed, PACK_CHANGE.removed].filter((change) => count(change) > 0).map((change) => `${count(change)} ${change}`);
  return parts.length ? parts.join(', ') : 'No control changed';
}

/**
 * A control's status from the entity's decision on it, the state of its pack version, [95] its evidence and findings, and
 * [101] the annual assessment: while it is overdue, every control checked each year is overdue too (T06).
 */
function statusOf(
  control: ControlRow,
  pack: PackRow,
  decision: DecisionRow | undefined,
  signals: ControlSignals,
  isAssessmentOverdue: boolean,
): Pick<ControlView, 'applicability' | 'rationale' | 'isRationaleApproved' | 'decidedByUserId' | 'decidedByName' | 'approvedByName' | 'evidence' | 'linkedEvidence' | 'openFindings' | 'status'> {
  const isPackReviewed = pack.status !== PACK_STATUS.unreviewed;
  // A row that only names an owner holds no decision: applicability is still undecided.
  const decided = decision?.decidedAt ? decision : undefined;
  // A clause that asks for nothing is not applicable once a person has reviewed the pack's mapping, unless the entity decided otherwise.
  const isNoObligation = control.coverage === CONTROL_COVERAGE.notApplicable && !decided;
  const applicability = isNoObligation ? APPLICABILITY.notApplicable : (decided?.applicability ?? APPLICABILITY.pending);
  const isRationaleApproved = isNoObligation ? isPackReviewed : decided?.approvedAt != null;
  return {
    applicability,
    rationale: isNoObligation ? NO_OBLIGATION_RATIONALE : (decided?.rationale ?? null),
    isRationaleApproved: applicability === APPLICABILITY.notApplicable && isRationaleApproved,
    decidedByUserId: isNoObligation ? null : (decided?.decidedByUserId ?? null),
    decidedByName: isNoObligation ? null : (decided?.decidedByName ?? null),
    approvedByName: isNoObligation ? (isPackReviewed ? pack.reviewedByName : null) : (decided?.approvedByName ?? null),
    evidence: signals.evidence,
    linkedEvidence: signals.linkedEvidence,
    openFindings: signals.openFindings,
    status: controlStatus({
      applicability,
      isRationaleApproved,
      isFailed: signals.isFailed,
      isOverdue: isAssessmentOverdue && control.cadence === CONTROL_CADENCE.annual,
      evidence: signals.evidence,
      isReviewed: signals.isReviewed,
    }),
  };
}

/**
 * For each pack the entity's licence takes, the versions the Controls tab shows: the in-force one (the active version,
 * else the latest loaded) and the latest preview, listed apart. A pack the licence excludes is left out (T01), though
 * its versions and decisions are kept.
 */
function shownVersions(packs: PackRow[], excludedKeys: string[]): PackRow[] {
  return PACK_KEYS.filter((key) => !excludedKeys.includes(key)).flatMap((key) => {
    const versions = packs.filter((pack) => pack.packKey === key);
    const inForce = versions.filter((pack) => !pack.isPreview);
    const shown = inForce.find((pack) => pack.status === PACK_STATUS.active) ?? inForce[0];
    const preview = versions.find((pack) => pack.isPreview);
    return [shown, preview].filter((pack) => pack !== undefined);
  });
}

/**
 * AC8: the entity's packs (newest version first, with each change report), the controls of the version shown for each
 * pack with their source and status, the readiness of the active in-force controls, and the packs that can be loaded.
 * Callers check read access first (`handle()`'s `entity` option).
 */
export async function listEntityControls(db: AppDatabase, workspaceId: string, entityId: string, definitions: Record<string, PackDefinition> = PACKS, now = new Date()): Promise<EntityControlsView> {
  const [entity] = isUuid(entityId) ? await db.select().from(legalEntities).where(and(eq(legalEntities.workspaceId, workspaceId), eq(legalEntities.id, entityId))) : [];
  if (!entity) {
    throw new NotFoundError('Legal entity not found');
  }
  const packs = await db
    .select()
    .from(controlPacks)
    .where(and(eq(controlPacks.workspaceId, workspaceId), eq(controlPacks.entityId, entityId)))
    .orderBy(asc(controlPacks.packKey), desc(controlPacks.version));
  const excludedKeys = Object.values(definitions)
    .filter((definition) => definition.excludedLicenceTypes.includes(entity.licenceType))
    .map((definition) => definition.key);
  const shown = shownVersions(packs, excludedKeys);
  const ids = packs.map((pack) => pack.id);
  const today = todayIn(entity.timeZone, now);
  const [controls, changes, decisions, signals, cycle] = await Promise.all([
    ids.length ? db.select().from(packControls).where(and(eq(packControls.workspaceId, workspaceId), inArray(packControls.packId, ids))) : [],
    ids.length ? db.select().from(packChanges).where(and(eq(packChanges.workspaceId, workspaceId), inArray(packChanges.packId, ids))).orderBy(asc(packChanges.controlRef)) : [],
    db
      .select({decision: entityControls, ownerName: users.name})
      .from(entityControls)
      .leftJoin(users, eq(users.id, entityControls.ownerUserId))
      .where(and(eq(entityControls.workspaceId, workspaceId), eq(entityControls.entityId, entityId))),
    controlSignals(db, workspaceId, entityId, today),
    assessmentCycle(db, workspaceId, entityId, today),
  ]);
  const isAssessmentOverdue = cycle.state === ASSESSMENT_CYCLE_STATE.overdue;
  const byRef = new Map(decisions.map((row) => [row.decision.controlRef, row]));
  const shownIds = new Set(shown.map((pack) => pack.id));
  const packOf = new Map(packs.map((pack) => [pack.id, pack]));
  const views: ControlView[] = controls
    .filter((control) => shownIds.has(control.packId))
    .sort((a, b) => a.controlRef.localeCompare(b.controlRef, undefined, {numeric: true}))
    .map((control) => {
      const pack = packOf.get(control.packId)!;
      const row = byRef.get(control.controlRef);
      const {id, packId, controlRef, sourceId, docTitle, docVersion, sourceUrl, retrievedOn, effectiveDate, clauseRef, clauseHeading, clauseText, classification, obligationType, featureId, cadence, cadenceBasis, requiredEvidence, coverage} = control;
      return {
        id, packId, controlRef, sourceId, docTitle, docVersion, sourceUrl, retrievedOn, effectiveDate, clauseRef, clauseHeading, clauseText, classification, obligationType, featureId, cadence, cadenceBasis, requiredEvidence, coverage,
        packVersion: pack.version,
        isPreview: pack.isPreview,
        ...statusOf(control, pack, row?.decision, signals.get(control.controlRef) ?? NO_SIGNALS, isAssessmentOverdue),
        owner: row?.decision.ownerUserId && row.ownerName ? {id: row.decision.ownerUserId, name: row.ownerName} : null,
      };
    });
  const counted = views.filter((view) => !view.isPreview && packOf.get(view.packId)!.status === PACK_STATUS.active);
  return {
    packs: packs.map((pack) => ({
      id: pack.id,
      packKey: pack.packKey,
      version: pack.version,
      title: pack.title,
      isPreview: pack.isPreview,
      status: pack.status,
      controlCount: controls.filter((control) => control.packId === pack.id).length,
      reviewedByName: pack.reviewedByName,
      reviewedAt: pack.reviewedAt,
      reviewNote: pack.reviewNote,
      publishedByName: pack.publishedByName,
      publishedAt: pack.publishedAt,
      supersededAt: pack.supersededAt,
      changeSummary: pack.changeSummary,
      changes: changes.filter((change) => change.packId === pack.id).map(({controlRef, change, applicability, isApprovalCleared}) => ({controlRef, change, applicability, isApprovalCleared})),
      createdAt: pack.createdAt,
    })),
    controls: views,
    readiness: readiness(counted.map((view) => view.status)),
    available: Object.values(definitions).map((definition) => ({
      key: definition.key,
      title: definition.title,
      version: definition.version,
      isPreview: definition.isPreview,
      isExcluded: definition.excludedLicenceTypes.includes(entity.licenceType),
      exclusionNote: definition.exclusionNote,
      loadedVersion: packs.find((pack) => pack.packKey === definition.key && pack.isPreview === definition.isPreview)?.version ?? null,
    })),
  };
}

async function packRow(db: AppDatabase, workspaceId: string, entityId: string, packId: string, isLocked: boolean): Promise<PackRow> {
  const query = db
    .select()
    .from(controlPacks)
    .where(and(eq(controlPacks.workspaceId, workspaceId), eq(controlPacks.entityId, entityId), eq(controlPacks.id, packId)));
  const [row] = isUuid(packId) ? (isLocked ? await query.for('update') : await query) : [];
  if (!row) {
    throw new NotFoundError(PACK_NOT_FOUND);
  }
  return row;
}

export async function getControlPack(db: AppDatabase, workspaceId: string, entityId: string, packId: string): Promise<PackView> {
  await packRow(db, workspaceId, entityId, packId, false);
  return (await listEntityControls(db, workspaceId, entityId, {})).packs.find((pack) => pack.id === packId)!;
}

/**
 * A compliance owner or an Admin loads the latest version of a pack for the entity, unreviewed (C4). Refused for a
 * licence the instruments exclude (T01), and for a version already loaded.
 */
export async function loadControlPack(
  db: AppDatabase,
  workspaceId: string,
  entityId: string,
  input: {packKey?: unknown},
  actor: Actor,
  caller: EntityCaller,
  now = new Date(),
  definitions: Record<string, PackDefinition> = PACKS,
): Promise<PackView> {
  // An own key only: a name such as "constructor" is not a pack.
  const definition = typeof input.packKey === 'string' && Object.hasOwn(definitions, input.packKey) ? definitions[input.packKey] : undefined;
  if (!definition) {
    throw new ValidationError(`packKey must be one of: ${Object.keys(definitions).join(', ')}`);
  }
  const id = newId();
  await db.transaction(async (tx) => {
    const entity = await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.manage);
    if (definition.excludedLicenceTypes.includes(entity.licenceType)) {
      throw new ValidationError(`This pack does not apply to this entity's licence. ${definition.exclusionNote}`);
    }
    // T13: a preview's version number never blocks loading an in-force version, nor the other way round.
    const loaded = await tx
      .select({version: controlPacks.version, isPreview: controlPacks.isPreview})
      .from(controlPacks)
      .where(and(eq(controlPacks.entityId, entityId), eq(controlPacks.packKey, definition.key)));
    const isLoaded = loaded.some((pack) => pack.version === definition.version || (pack.isPreview === definition.isPreview && pack.version > definition.version));
    if (isLoaded) {
      throw new ValidationError(`Version ${definition.version} of this pack is already loaded`);
    }
    await tx.insert(controlPacks).values({id, workspaceId, entityId, packKey: definition.key, version: definition.version, title: definition.title, isPreview: definition.isPreview, createdAt: now});
    await tx.insert(packControls).values(definition.controls.map((control) => controlColumns(control, {workspaceId, entityId, packId: id})));
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.packLoaded, subjectKind: AUDIT_SUBJECT.controlPack, subjectId: id, toValue: String(definition.version)}, actor, now);
  });
  return getControlPack(db, workspaceId, entityId, id);
}

/** A control's columns from its definition: everything but its test ids, which the traceability matrix keeps. */
function controlColumns(control: PackControlDefinition, owner: {workspaceId: string; entityId: string; packId: string}) {
  const {controlRef, sourceId, docTitle, docVersion, sourceUrl, retrievedOn, effectiveDate, clauseRef, clauseHeading, clauseText, classification, obligationType, featureId, cadence, cadenceBasis, requiredEvidence, coverage} = control;
  return {id: newId(), ...owner, controlRef, sourceId, docTitle, docVersion, sourceUrl, retrievedOn, effectiveDate, clauseRef, clauseHeading, clauseText, classification, obligationType, featureId, cadence, cadenceBasis, requiredEvidence, coverage};
}

/**
 * AC5: a compliance owner or an Admin, signed in, reviews a loaded version's source mapping with a note saying what they
 * checked. Their name and the date are kept. Only an unreviewed version can be reviewed.
 */
export async function reviewControlPack(db: AppDatabase, workspaceId: string, entityId: string, packId: string, input: {note?: unknown}, actor: Actor, caller: EntityCaller, now = new Date()): Promise<PackView> {
  const reviewer = person(actor);
  const text = optionalText(input.note, 'note');
  const note = text ? atMost(text, PACK_REVIEW_NOTE_MAX_LENGTH, 'note') : null;
  if (!note) {
    throw new ValidationError('Review note: say what you checked in the source mapping');
  }
  await db.transaction(async (tx) => {
    await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.manage);
    const pack = await packRow(tx, workspaceId, entityId, packId, true);
    if (pack.status !== PACK_STATUS.unreviewed) {
      throw new ValidationError('This version has already been reviewed');
    }
    await tx
      .update(controlPacks)
      .set({status: PACK_STATUS.reviewed, reviewedByUserId: reviewer.userId, reviewedByName: reviewer.name, reviewedAt: now, reviewNote: note})
      .where(eq(controlPacks.id, packId));
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.packReviewed, subjectKind: AUDIT_SUBJECT.controlPack, subjectId: packId, fromValue: PACK_STATUS.unreviewed, toValue: PACK_STATUS.reviewed, note}, actor, now);
  });
  return getControlPack(db, workspaceId, entityId, packId);
}

/**
 * T01, T13, AC5: a compliance owner or an Admin, signed in, publishes a reviewed, in-force version. It becomes the
 * entity's active version; the one it replaces is superseded and kept, with its controls, and a change report is
 * recorded. Refused for an unreviewed version, a preview, an excluded licence, and a control without its source
 * metadata or tests. `markObligationsApplicable`: the publisher also marks every control that asks for something, and
 * that nobody has decided yet, as applicable.
 */
export async function publishControlPack(
  db: AppDatabase,
  workspaceId: string,
  entityId: string,
  packId: string,
  input: {markObligationsApplicable?: unknown},
  actor: Actor,
  caller: EntityCaller,
  now = new Date(),
  definitions: Record<string, PackDefinition> = PACKS,
): Promise<PackView> {
  const publisher = person(actor);
  await db.transaction(async (tx) => {
    const entity = await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.manage);
    const pack = await packRow(tx, workspaceId, entityId, packId, true);
    if (pack.status === PACK_STATUS.unreviewed) {
      throw new ValidationError('Review the source mapping of this version before publishing it');
    }
    if (pack.status !== PACK_STATUS.reviewed) {
      throw new ValidationError('Only a reviewed version that has not been published can be published');
    }
    if (pack.isPreview) {
      throw new ValidationError('A preview pack is a proposal, not in force: it cannot be published');
    }
    const definition = definitions[pack.packKey];
    if (definition?.excludedLicenceTypes.includes(entity.licenceType)) {
      throw new ValidationError(`This pack does not apply to this entity's licence. ${definition.exclusionNote}`);
    }
    const controls = await tx.select().from(packControls).where(eq(packControls.packId, packId));
    const testsOf = new Map((definition?.controls ?? []).map((control) => [control.controlRef, control.testIds]));
    const incomplete = controls.filter((control) => !hasSourceMetadata(control) || !hasTests(testsOf.get(control.controlRef) ?? []));
    if (incomplete.length > 0) {
      throw new ValidationError(`These controls lack source metadata or tests: ${incomplete.map((control) => control.controlRef).join(', ')}`);
    }
    const [active] = await tx
      .select()
      .from(controlPacks)
      .where(and(eq(controlPacks.entityId, entityId), eq(controlPacks.packKey, pack.packKey), eq(controlPacks.status, PACK_STATUS.active)))
      .for('update');
    const before = active ? await tx.select().from(packControls).where(eq(packControls.packId, active.id)) : [];
    const changes = active ? packDiff(before, controls) : [];
    const summary = changeSummaryText(changes, controls.length, !active);
    const changedRefs = changes.filter((change) => change.change === PACK_CHANGE.changed).map((change) => change.controlRef);
    // [105] T13: read before they are cleared, for the change report's migration.
    const approvedRefs = await approvedRefsOf(tx, entityId, changedRefs);
    if (active) {
      await tx.update(controlPacks).set({status: PACK_STATUS.superseded, supersededAt: now}).where(eq(controlPacks.id, active.id));
      // [101] An assessment not yet approved goes on against the new version; its attestations are by control reference.
      await tx
        .update(cimaAssessments)
        .set({packId, updatedAt: now})
        .where(and(eq(cimaAssessments.entityId, entityId), eq(cimaAssessments.packId, active.id), ne(cimaAssessments.status, ASSESSMENT_STATUS.approved)));
    }
    await tx
      .update(controlPacks)
      .set({status: PACK_STATUS.active, publishedByUserId: publisher.userId, publishedByName: publisher.name, publishedAt: now, changeSummary: summary})
      .where(eq(controlPacks.id, packId));
    // A clause whose text or mapping changed needs a fresh approval of any not-applicable rationale, and [101] attesting
    // again in an assessment not yet approved: its earlier attestation no longer counts.
    if (changedRefs.length > 0) {
      await tx
        .update(entityControls)
        .set({approvedByUserId: null, approvedByName: null, approvedAt: null, updatedAt: now})
        .where(and(eq(entityControls.entityId, entityId), inArray(entityControls.controlRef, changedRefs)));
      const openAssessments = tx
        .select({id: cimaAssessments.id})
        .from(cimaAssessments)
        .where(and(eq(cimaAssessments.entityId, entityId), eq(cimaAssessments.packId, packId), ne(cimaAssessments.status, ASSESSMENT_STATUS.approved)));
      await tx
        .update(cimaAssessmentAttestations)
        .set({needsReattest: true})
        .where(and(eq(cimaAssessmentAttestations.entityId, entityId), inArray(cimaAssessmentAttestations.assessmentId, openAssessments), inArray(cimaAssessmentAttestations.controlRef, changedRefs)));
    }
    if (input.markObligationsApplicable === true) {
      await markApplicable(tx, workspaceId, entityId, controls, publisher, now);
    }
    if (changes.length > 0) {
      const migration = await migrationOf(tx, entityId, changes, controls, approvedRefs);
      await tx.insert(packChanges).values(migration.map((change) => ({id: newId(), workspaceId, entityId, packId, ...change, createdAt: now})));
    }
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.packPublished, subjectKind: AUDIT_SUBJECT.controlPack, subjectId: packId, fromValue: PACK_STATUS.reviewed, toValue: PACK_STATUS.active, note: summary}, actor, now);
  });
  return getControlPack(db, workspaceId, entityId, packId);
}

/** [105] T13: the controls among `refs` whose not-applicable rationale is approved. */
async function approvedRefsOf(tx: AppDatabase, entityId: string, refs: string[]): Promise<Set<string>> {
  const rows = refs.length
    ? await tx
        .select({controlRef: entityControls.controlRef})
        .from(entityControls)
        .where(and(eq(entityControls.entityId, entityId), inArray(entityControls.controlRef, refs), isNotNull(entityControls.approvedAt)))
    : [];
  return new Set(rows.map((row) => row.controlRef));
}

/**
 * [105] T13: the change report's migration, read once publishing has set its decisions, so each row states the entity's
 * decision on the control as it now is: carried over by control reference, set by this publish (marking obligations
 * applicable), or not applicable for a clause that asks for nothing (as the Controls tab shows it); null: still to
 * decide. `approvedRefs`: the changed clauses whose approved not-applicable rationale publishing cleared.
 */
async function migrationOf(tx: AppDatabase, entityId: string, changes: {controlRef: string; change: PackChange}[], controls: ControlRow[], approvedRefs: Set<string>): Promise<PackChangeView[]> {
  const decisions = await tx
    .select()
    .from(entityControls)
    .where(and(eq(entityControls.entityId, entityId), inArray(entityControls.controlRef, changes.map((change) => change.controlRef))));
  const decided = new Map(decisions.filter((row) => row.decidedAt).map((row) => [row.controlRef, row.applicability]));
  const noObligation = new Set(controls.filter((control) => control.coverage === CONTROL_COVERAGE.notApplicable).map((control) => control.controlRef));
  return changes.map(({controlRef, change}) => ({
    controlRef,
    change,
    applicability: decided.get(controlRef) ?? (noObligation.has(controlRef) ? APPLICABILITY.notApplicable : null),
    isApprovalCleared: approvedRefs.has(controlRef),
  }));
}

/**
 * The controls that ask for something and that nobody has decided on yet become applicable, decided by the publisher.
 * A clause the pack leaves to a per-entity decision (coverage pending) is not marked.
 */
async function markApplicable(tx: AppDatabase, workspaceId: string, entityId: string, controls: ControlRow[], publisher: {userId: string; name: string}, now: Date): Promise<void> {
  const rows = controls
    .filter((control) => control.coverage === CONTROL_COVERAGE.nativeWorkflow || control.coverage === CONTROL_COVERAGE.externalEvidence)
    .map((control) => ({
      id: newId(),
      workspaceId,
      entityId,
      controlRef: control.controlRef,
      applicability: APPLICABILITY.applicable,
      decidedByUserId: publisher.userId,
      decidedByName: publisher.name,
      decidedAt: now,
      createdAt: now,
      updatedAt: now,
    }));
  if (rows.length > 0) {
    await tx
      .insert(entityControls)
      .values(rows)
      .onConflictDoUpdate({
        target: [entityControls.entityId, entityControls.controlRef],
        set: {applicability: APPLICABILITY.applicable, decidedByUserId: publisher.userId, decidedByName: publisher.name, decidedAt: now, updatedAt: now},
        setWhere: isNull(entityControls.decidedAt),
      });
  }
}

async function controlRow(db: AppDatabase, workspaceId: string, entityId: string, controlId: string): Promise<ControlRow> {
  const [row] = isUuid(controlId)
    ? await db
        .select()
        .from(packControls)
        .where(and(eq(packControls.workspaceId, workspaceId), eq(packControls.entityId, entityId), eq(packControls.id, controlId)))
    : [];
  if (!row) {
    throw new NotFoundError(CONTROL_NOT_FOUND);
  }
  return row;
}

/** One control as the Controls tab shows it, in the version it belongs to. */
export async function getEntityControl(db: AppDatabase, workspaceId: string, entityId: string, controlId: string, now = new Date()): Promise<ControlView> {
  const control = await controlRow(db, workspaceId, entityId, controlId);
  const [pack] = await db.select().from(controlPacks).where(eq(controlPacks.id, control.packId));
  const [entity] = await db.select({timeZone: legalEntities.timeZone}).from(legalEntities).where(eq(legalEntities.id, entityId));
  const today = todayIn(entity.timeZone, now);
  const [signals, cycle] = await Promise.all([controlSignals(db, workspaceId, entityId, today), assessmentCycle(db, workspaceId, entityId, today)]);
  const [row] = await db
    .select({decision: entityControls, ownerName: users.name})
    .from(entityControls)
    .leftJoin(users, eq(users.id, entityControls.ownerUserId))
    .where(and(eq(entityControls.entityId, entityId), eq(entityControls.controlRef, control.controlRef)));
  const {id, packId, controlRef, sourceId, docTitle, docVersion, sourceUrl, retrievedOn, effectiveDate, clauseRef, clauseHeading, clauseText, classification, obligationType, featureId, cadence, cadenceBasis, requiredEvidence, coverage} = control;
  return {
    id, packId, controlRef, sourceId, docTitle, docVersion, sourceUrl, retrievedOn, effectiveDate, clauseRef, clauseHeading, clauseText, classification, obligationType, featureId, cadence, cadenceBasis, requiredEvidence, coverage,
    packVersion: pack.version,
    isPreview: pack.isPreview,
    ...statusOf(control, pack, row?.decision, signals.get(control.controlRef) ?? NO_SIGNALS, cycle.state === ASSESSMENT_CYCLE_STATE.overdue),
    owner: row?.decision.ownerUserId && row.ownerName ? {id: row.decision.ownerUserId, name: row.ownerName} : null,
  };
}

/** A member of this workspace, who can own a control; null clears the owner. */
async function ownerId(tx: AppDatabase, workspaceId: string, value: unknown): Promise<string | null> {
  if (value === null) {
    return null;
  }
  const [member] =
    typeof value === 'string' && isUuid(value)
      ? await tx
          .select({userId: memberships.userId})
          .from(memberships)
          .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, value.toLowerCase())))
      : [];
  if (!member) {
    throw new ValidationError('ownerUserId must be a member of this workspace');
  }
  return member.userId;
}

/**
 * AC3: a compliance owner or a contributor (or an Admin) records whether a control applies, and who owns it. Not
 * applicable needs a rationale, and counts only once another person approves it; changing applicability clears an
 * approval. The audit note names the fields changed.
 */
export async function updateEntityControl(
  db: AppDatabase,
  workspaceId: string,
  entityId: string,
  controlId: string,
  input: {applicability?: unknown; rationale?: unknown; ownerUserId?: unknown},
  actor: Actor,
  caller: EntityCaller,
  now = new Date(),
): Promise<ControlView> {
  await db.transaction(async (tx) => {
    await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    const control = await controlRow(tx, workspaceId, entityId, controlId);
    const [current] = await tx
      .select()
      .from(entityControls)
      .where(and(eq(entityControls.entityId, entityId), eq(entityControls.controlRef, control.controlRef)))
      .for('update');
    const applicability = input.applicability === undefined ? (current?.applicability ?? APPLICABILITY.pending) : APPLICABILITIES.find((value) => value === input.applicability);
    if (!applicability) {
      throw new ValidationError(`applicability must be one of: ${APPLICABILITIES.join(', ')}`);
    }
    const sent = optionalText(input.rationale, 'rationale');
    const rationale = applicability === APPLICABILITY.notApplicable ? (input.rationale === undefined ? (current?.rationale ?? null) : sent && atMost(sent, CONTROL_RATIONALE_MAX_LENGTH, 'rationale')) : null;
    if (applicability === APPLICABILITY.notApplicable && !rationale) {
      throw new ValidationError('Rationale: say why this control does not apply to the entity');
    }
    const owner = input.ownerUserId === undefined ? (current?.ownerUserId ?? null) : await ownerId(tx, workspaceId, input.ownerUserId);
    // Only applicability or a rationale sent makes a decision: an owner alone leaves applicability undecided.
    const isDecisionSent = input.applicability !== undefined || (input.rationale !== undefined && current?.decidedAt != null);
    const isDecisionChanged = isDecisionSent && (!current?.decidedAt || applicability !== current.applicability || rationale !== (current.rationale ?? null));
    if (isDecisionChanged && applicability === APPLICABILITY.notApplicable && !actor.userId) {
      throw new ForbiddenError('Only a person signed in to App Register can mark a control not applicable: a script or an API key cannot');
    }
    const changed = [isDecisionChanged && 'applicability', owner !== (current?.ownerUserId ?? null) && 'owner'].filter(Boolean);
    if (changed.length === 0) {
      return;
    }
    const decision = isDecisionChanged
      ? {applicability, rationale, decidedByUserId: actor.userId ?? null, decidedByName: actor.name, decidedAt: now, approvedByUserId: null, approvedByName: null, approvedAt: null}
      : {};
    if (current) {
      await tx.update(entityControls).set({...decision, ownerUserId: owner, updatedAt: now}).where(eq(entityControls.id, current.id));
    } else {
      // An owner-only row keeps applicability pending with no decidedAt, which reads as undecided.
      await tx.insert(entityControls).values({id: newId(), workspaceId, entityId, controlRef: control.controlRef, applicability: isDecisionChanged ? applicability : APPLICABILITY.pending, ...decision, ownerUserId: owner, createdAt: now, updatedAt: now});
    }
    await recordEvent(
      tx,
      workspaceId,
      {action: AUDIT_ACTION.controlChanged, subjectKind: AUDIT_SUBJECT.entityControl, subjectId: controlId, fromValue: current?.applicability ?? null, toValue: isDecisionChanged ? applicability : (current?.applicability ?? null), note: changed.join(', ')},
      actor,
      now,
    );
  });
  return getEntityControl(db, workspaceId, entityId, controlId);
}

/**
 * AC3: a compliance owner or an independent reviewer (or an Admin), signed in, approves the rationale of a control
 * marked not applicable. Never the person who wrote it: no decision approves itself.
 */
export async function approveEntityControl(db: AppDatabase, workspaceId: string, entityId: string, controlId: string, actor: Actor, caller: EntityCaller, now = new Date()): Promise<ControlView> {
  const approver = person(actor);
  await db.transaction(async (tx) => {
    await openEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.approve);
    const control = await controlRow(tx, workspaceId, entityId, controlId);
    const [current] = await tx
      .select()
      .from(entityControls)
      .where(and(eq(entityControls.entityId, entityId), eq(entityControls.controlRef, control.controlRef)))
      .for('update');
    if (!current || current.applicability !== APPLICABILITY.notApplicable) {
      throw new ValidationError('Only a control marked not applicable, with its rationale, can be approved');
    }
    if (current.approvedAt) {
      return;
    }
    if (current.decidedByUserId === approver.userId) {
      throw new ForbiddenError('You wrote this rationale: someone else must approve it');
    }
    if (!current.decidedByUserId) {
      throw new ForbiddenError('Nobody signed in stands behind this rationale any more: mark the control not applicable again first');
    }
    await tx.update(entityControls).set({approvedByUserId: approver.userId, approvedByName: approver.name, approvedAt: now, updatedAt: now}).where(eq(entityControls.id, current.id));
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.controlApproved, subjectKind: AUDIT_SUBJECT.entityControl, subjectId: controlId, toValue: APPLICABILITY.notApplicable}, actor, now);
  });
  return getEntityControl(db, workspaceId, entityId, controlId);
}

/** A repeated publish or review answers with the pack as it is now (`replayBody`), found by its id alone. */
export async function getControlPackById(db: AppDatabase, workspaceId: string, packId: string): Promise<PackView> {
  const [row] = isUuid(packId) ? await db.select({entityId: controlPacks.entityId}).from(controlPacks).where(and(eq(controlPacks.workspaceId, workspaceId), eq(controlPacks.id, packId))) : [];
  if (!row) {
    throw new NotFoundError(PACK_NOT_FOUND);
  }
  return getControlPack(db, workspaceId, row.entityId, packId);
}

/** A repeated change or approval answers with the control as it is now (`replayBody`), found by its id alone. */
export async function getEntityControlById(db: AppDatabase, workspaceId: string, controlId: string): Promise<ControlView> {
  const [row] = isUuid(controlId) ? await db.select({entityId: packControls.entityId}).from(packControls).where(and(eq(packControls.workspaceId, workspaceId), eq(packControls.id, controlId))) : [];
  if (!row) {
    throw new NotFoundError(CONTROL_NOT_FOUND);
  }
  return getEntityControl(db, workspaceId, row.entityId, controlId);
}
