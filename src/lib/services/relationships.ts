import {and, asc, eq, isNull, or, sql, type SQL} from 'drizzle-orm';
import {alias} from 'drizzle-orm/pg-core';
import {
  AUDIT_ACTION,
  RELATIONSHIP_TARGET,
  RELATIONSHIP_TARGETS,
  RELATIONSHIP_VERIFICATION,
  RELATIONSHIP_VERIFICATIONS,
  SOURCE_NAME_MAX_LENGTH,
  type RelationshipTarget,
  type RelationshipVerification,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {appRelationships, apps} from '@/lib/db/schema';
import type {Actor} from './actor';
import {NotFoundError, ValidationError} from './errors';
import {recordAppEvent} from './notice-actions';
import {optionalText} from './validation';

/**
 * [44] Verified relationships (spec §3 P1 App relationship view, "only where verified"). A relationship says what an app
 * depends on (another app, an API, a data store or a service) and how that is known: entered by a person (who is
 * recorded), or imported from a named source. Nothing inferred is ever stored, so nothing unverified can be shown.
 * Removing one keeps the row (removed_at) and both are audit events, so archiving an app keeps its relationships and
 * their history; an archived app still shows them, marked as archived, and they cannot change until it is unarchived.
 */

export type RelationshipView = {
  id: string;
  appId: string;
  appName: string;
  /** The app that depends is archived: its "Used by" entry says so. */
  isAppArchived: boolean;
  targetKind: RelationshipTarget;
  targetAppId: string | null;
  /** The other app's name, or the API, data store or service's name. */
  targetName: string;
  isTargetArchived: boolean;
  description: string | null;
  verification: RelationshipVerification;
  verifiedBy: string;
  createdAt: Date;
};

export type RelationshipsOfApp = {dependsOn: RelationshipView[]; usedBy: RelationshipView[]};

const DESCRIPTION_MAX_LENGTH = 500;
const target = alias(apps, 'target_app');

function validChoice<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
  if (!(allowed as readonly unknown[]).includes(value)) {
    throw new ValidationError(`${label} must be one of: ${allowed.join(', ')}`);
  }
  return value as T;
}

function validName(value: unknown, label: string): string {
  const text = optionalText(value, label);
  // No control characters, as for a source token's label.
  if (!text || text.length > SOURCE_NAME_MAX_LENGTH || /[\u0000-\u001f\u007f]/.test(text)) {
    throw new ValidationError(`${label}: 1 to ${SOURCE_NAME_MAX_LENGTH} characters`);
  }
  return text;
}

/**
 * The app by its id in any letter case. `isActiveOnly` refuses an archived one; `isLocked` also holds its row until the
 * change commits, so an archive of it waits (or wins first). Only the app whose relationships change is locked, never
 * the target, so two apps adding each other cannot deadlock.
 */
async function findApp(db: AppDatabase, workspaceId: string, appId: string, {isActiveOnly = false, isLocked = false} = {}) {
  if (!isUuid(appId)) {
    throw new NotFoundError('App not found');
  }
  const query = db
    .select({id: apps.id, name: apps.name, archivedAt: apps.archivedAt})
    .from(apps)
    .where(and(eq(apps.workspaceId, workspaceId), eq(apps.id, appId), isActiveOnly ? isNull(apps.archivedAt) : undefined));
  const [app] = isLocked ? await query.for('no key update') : await query;
  if (!app) {
    throw new NotFoundError('App not found');
  }
  return app;
}

/** Relationships that are not removed, with both apps' names and whether each is archived. */
async function views(db: AppDatabase, workspaceId: string, where: SQL | undefined): Promise<RelationshipView[]> {
  const source = alias(apps, 'source_app');
  const rows = await db
    .select({row: appRelationships, appName: source.name, appArchivedAt: source.archivedAt, targetAppName: target.name, targetArchivedAt: target.archivedAt})
    .from(appRelationships)
    .innerJoin(source, and(eq(source.id, appRelationships.appId), eq(source.workspaceId, appRelationships.workspaceId)))
    .leftJoin(target, and(eq(target.id, appRelationships.targetAppId), eq(target.workspaceId, appRelationships.workspaceId)))
    .where(and(eq(appRelationships.workspaceId, workspaceId), isNull(appRelationships.removedAt), where))
    .orderBy(asc(appRelationships.createdAt));
  return rows.map(({row, appName, appArchivedAt, targetAppName, targetArchivedAt}) => ({
    id: row.id,
    appId: row.appId,
    appName,
    isAppArchived: appArchivedAt !== null,
    targetKind: row.targetKind,
    targetAppId: row.targetAppId,
    targetName: targetAppName ?? row.targetName ?? '',
    isTargetArchived: targetArchivedAt !== null && targetArchivedAt !== undefined,
    description: row.description,
    verification: row.verification,
    verifiedBy: row.verifiedBy,
    createdAt: row.createdAt,
  }));
}

/** Both directions for one app (active or archived): what it depends on, and which apps depend on it. Removed ones are left out. */
export async function listRelationships(db: AppDatabase, workspaceId: string, appId: string): Promise<RelationshipsOfApp> {
  const app = await findApp(db, workspaceId, appId);
  const all = await views(db, workspaceId, or(eq(appRelationships.appId, app.id), eq(appRelationships.targetAppId, app.id)));
  return {dependsOn: all.filter((view) => view.appId === app.id), usedBy: all.filter((view) => view.targetAppId === app.id)};
}

/** One relationship that is not removed (an idempotent repeat of the POST that recorded it answers with it). */
export async function getRelationship(db: AppDatabase, workspaceId: string, relationshipId: string): Promise<RelationshipView> {
  const [view] = isUuid(relationshipId) ? await views(db, workspaceId, eq(appRelationships.id, relationshipId)) : [];
  if (!view) {
    throw new NotFoundError('Relationship not found');
  }
  return view;
}

/**
 * Records a verified relationship from an active app to an active target. `verification` is required: "person" records
 * the signed-in person as who entered it (an API key, a script or an agent, cannot claim it); "source" needs the source's
 * name. The target is another app of the workspace (not itself), or a named API, data store or service. The same target
 * cannot be recorded twice while the first is in place.
 */
export async function addRelationship(
  db: AppDatabase,
  workspaceId: string,
  appId: string,
  input: {targetKind?: unknown; targetAppId?: unknown; targetName?: unknown; description?: unknown; verification?: unknown; sourceName?: unknown},
  actor: Actor,
): Promise<RelationshipView> {
  const targetKind = validChoice(input.targetKind, RELATIONSHIP_TARGETS, 'targetKind');
  const verification = validChoice(input.verification, RELATIONSHIP_VERIFICATIONS, 'verification');
  if (verification === RELATIONSHIP_VERIFICATION.person && actor.keyId !== null) {
    throw new ValidationError('An API key cannot record a relationship as entered by a person: use verification "source" with the name of the source');
  }
  const verifiedBy = verification === RELATIONSHIP_VERIFICATION.source ? validName(input.sourceName, 'sourceName') : actor.name;
  const description = optionalText(input.description, 'description');
  if (description && description.length > DESCRIPTION_MAX_LENGTH) {
    throw new ValidationError(`description: at most ${DESCRIPTION_MAX_LENGTH} characters`);
  }
  const id = newId();
  await db.transaction(async (tx) => {
    const app = await findApp(tx, workspaceId, appId, {isActiveOnly: true, isLocked: true});
    let targetAppId: string | null = null;
    let targetName: string | null = null;
    let named: string;
    if (targetKind === RELATIONSHIP_TARGET.app) {
      const other = await findApp(tx, workspaceId, typeof input.targetAppId === 'string' ? input.targetAppId : '', {isActiveOnly: true}).catch(() => {
        throw new ValidationError('Pick an active application of this workspace (targetAppId)');
      });
      if (other.id === app.id) {
        throw new ValidationError('An application cannot depend on itself');
      }
      targetAppId = other.id;
      named = other.name;
    } else {
      targetName = validName(input.targetName, 'targetName');
      named = targetName;
    }
    const sameTarget = targetAppId ? eq(appRelationships.targetAppId, targetAppId) : sql`lower(${appRelationships.targetName}) = lower(${targetName})`;
    const [existing] = await tx
      .select({id: appRelationships.id})
      .from(appRelationships)
      .where(and(eq(appRelationships.workspaceId, workspaceId), eq(appRelationships.appId, app.id), eq(appRelationships.targetKind, targetKind), isNull(appRelationships.removedAt), sameTarget));
    if (existing) {
      throw new ValidationError(`${app.name} already depends on ${named}: remove that relationship first to record it again`);
    }
    await tx.insert(appRelationships).values({id, workspaceId, appId: app.id, targetKind, targetAppId, targetName, description, verification, verifiedBy});
    await recordAppEvent(tx, workspaceId, app.id, {action: AUDIT_ACTION.relationshipAdded, actor, fromValue: null, toValue: targetKind, note: `Depends on ${named} (${verification === RELATIONSHIP_VERIFICATION.source ? `imported from ${verifiedBy}` : 'entered by a person'})`});
  });
  return getRelationship(db, workspaceId, id);
}

/**
 * Removes a relationship between two active apps (or from an active app to a named target): the row stays (removed_at)
 * and an audit event says so. A repeat changes nothing. While either app is archived, its relationships stay as they are.
 */
export async function removeRelationship(db: AppDatabase, workspaceId: string, appId: string, relationshipId: string, actor: Actor): Promise<void> {
  await db.transaction(async (tx) => {
    const app = await findApp(tx, workspaceId, appId, {isActiveOnly: true, isLocked: true});
    const [row] = isUuid(relationshipId)
      ? await tx
          .select({row: appRelationships, targetAppName: target.name, targetArchivedAt: target.archivedAt})
          .from(appRelationships)
          .leftJoin(target, and(eq(target.id, appRelationships.targetAppId), eq(target.workspaceId, appRelationships.workspaceId)))
          .where(and(eq(appRelationships.workspaceId, workspaceId), eq(appRelationships.appId, app.id), eq(appRelationships.id, relationshipId)))
          .for('update', {of: appRelationships})
      : [];
    if (!row) {
      throw new NotFoundError('Relationship not found');
    }
    if (row.row.removedAt) {
      return;
    }
    if (row.targetArchivedAt) {
      throw new ValidationError(`${row.targetAppName} is archived: unarchive it to change its relationships`);
    }
    await tx.update(appRelationships).set({removedAt: new Date()}).where(eq(appRelationships.id, row.row.id));
    await recordAppEvent(tx, workspaceId, app.id, {action: AUDIT_ACTION.relationshipRemoved, actor, fromValue: row.row.targetKind, toValue: null, note: `No longer depends on ${row.targetAppName ?? row.row.targetName}`});
  });
}
