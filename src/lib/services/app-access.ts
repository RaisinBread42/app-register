import {and, asc, eq, isNull, sql, type SQL} from 'drizzle-orm';
import {
  ACCESS_NOTE_MAX_LENGTH,
  ACCESS_SOURCE,
  AUDIT_ACTION,
  type AccessSource,
  type PersonStatus,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {appAccess, apps, people} from '@/lib/db/schema';
import type {Actor} from './actor';
import {isUniqueViolation, NotFoundError, ValidationError} from './errors';
import {recordAppEvent} from './notice-actions';
import {createPerson} from './people';
import {atMost, optionalText, requiredText} from './validation';

/**
 * [79] Who has access to which application, in some role (no role levels). Access is recorded by hand, from a CSV file
 * or through the API (a script, or an AI agent that found it in Azure or Cloudflare); someone not yet in People is
 * added. App Register tracks access, it never grants or revokes it: marking it removed records who, when and why, and
 * the row stays as history. Every change is an audit event that names the person by id, never by email.
 */

export type AccessView = {
  id: string;
  appId: string;
  appName: string;
  isAppArchived: boolean;
  personId: string;
  personName: string;
  personStatus: PersonStatus;
  note: string | null;
  source: AccessSource;
  addedAt: Date;
  addedBy: string;
  removedAt: Date | null;
  removedBy: string | null;
  removalReason: string | null;
};

/** Who gets access: someone in People by id, or by email (added to People with this name when new). */
export type AddAccessInput = {personId?: unknown; email?: unknown; name?: unknown; note?: unknown};

const SOURCE_WORDS: Record<AccessSource, string> = {
  [ACCESS_SOURCE.manual]: 'by hand',
  [ACCESS_SOURCE.csv]: 'from a CSV import',
  [ACCESS_SOURCE.api]: 'through the API',
};

/** Access rows with their app and person, filtered by `where`; active first, then removed, each oldest first. */
export async function accessViews(db: AppDatabase, workspaceId: string, where: SQL | undefined): Promise<AccessView[]> {
  const rows = await db
    .select({row: appAccess, appName: apps.name, appArchivedAt: apps.archivedAt, personName: people.name, personStatus: people.status})
    .from(appAccess)
    .innerJoin(apps, and(eq(apps.id, appAccess.appId), eq(apps.workspaceId, appAccess.workspaceId)))
    .innerJoin(people, and(eq(people.id, appAccess.personId), eq(people.workspaceId, appAccess.workspaceId)))
    .where(and(eq(appAccess.workspaceId, workspaceId), where))
    .orderBy(sql`${appAccess.removedAt} is not null`, asc(appAccess.addedAt), asc(people.name));
  return rows.map(({row, appName, appArchivedAt, personName, personStatus}) => ({
    id: row.id,
    appId: row.appId,
    appName,
    isAppArchived: appArchivedAt !== null,
    personId: row.personId,
    personName,
    personStatus: personStatus as PersonStatus,
    note: row.note,
    source: row.source,
    addedAt: row.addedAt,
    addedBy: row.addedBy,
    removedAt: row.removedAt,
    removedBy: row.removedBy,
    removalReason: row.removalReason,
  }));
}

/** The app by id (active or archived); `isActiveOnly` refuses an archived one, `isLocked` holds it until the change commits. */
async function findApp(db: AppDatabase, workspaceId: string, appId: string, {isActiveOnly = false, isLocked = false} = {}) {
  if (!isUuid(appId)) {
    throw new NotFoundError('App not found');
  }
  const query = db
    .select({id: apps.id, name: apps.name})
    .from(apps)
    .where(and(eq(apps.workspaceId, workspaceId), eq(apps.id, appId), isActiveOnly ? isNull(apps.archivedAt) : undefined));
  const [app] = isLocked ? await query.for('no key update') : await query;
  if (!app) {
    throw new NotFoundError('App not found');
  }
  return app;
}

/** Everyone who has or had access to the app (active or archived): the active rows first, then the history. */
export async function listAccess(db: AppDatabase, workspaceId: string, appId: string): Promise<AccessView[]> {
  const app = await findApp(db, workspaceId, appId);
  return accessViews(db, workspaceId, eq(appAccess.appId, app.id));
}

/** One access row (an idempotent repeat of the POST that recorded or removed it answers with it). */
export async function getAccess(db: AppDatabase, workspaceId: string, accessId: string): Promise<AccessView> {
  const [view] = isUuid(accessId) ? await accessViews(db, workspaceId, eq(appAccess.id, accessId)) : [];
  if (!view) {
    throw new NotFoundError('Access not found');
  }
  return view;
}

/** The person access is for: by id in this workspace, or by email; someone new by email is added to People. */
async function findOrAddPerson(tx: AppDatabase, workspaceId: string, input: AddAccessInput): Promise<{id: string; isNew: boolean}> {
  if (input.personId !== undefined && input.personId !== null) {
    const [person] =
      typeof input.personId === 'string' && isUuid(input.personId)
        ? await tx.select({id: people.id}).from(people).where(and(eq(people.workspaceId, workspaceId), eq(people.id, input.personId)))
        : [];
    if (!person) {
      throw new ValidationError('personId must be a person of this workspace');
    }
    return {id: person.id, isNew: false};
  }
  const email = requiredText(input.email, 'personId or email').toLowerCase();
  const [known] = await tx.select({id: people.id}).from(people).where(and(eq(people.workspaceId, workspaceId), eq(people.email, email)));
  if (known) {
    return {id: known.id, isNew: false};
  }
  const name = optionalText(input.name, 'name');
  if (!name) {
    throw new ValidationError('No one in People has this email: send their name too, so they can be added');
  }
  return {id: (await createPerson(tx, workspaceId, {name, email})).id, isNew: true};
}

/**
 * Records that a person has access to an active app, with an optional note. A person who left can be recorded too (that
 * is what a leaver check finds). The same person cannot have two active rows for one app.
 */
export async function addAccess(
  db: AppDatabase,
  workspaceId: string,
  appId: string,
  input: AddAccessInput,
  actor: Actor,
  source: AccessSource,
): Promise<AccessView> {
  const noteText = optionalText(input.note, 'note');
  const note = noteText && atMost(noteText, ACCESS_NOTE_MAX_LENGTH, 'note');
  const id = newId();
  try {
    await db.transaction(async (tx) => {
      const app = await findApp(tx, workspaceId, appId, {isActiveOnly: true, isLocked: true});
      const person = await findOrAddPerson(tx, workspaceId, input);
      const [existing] = await tx
        .select({id: appAccess.id})
        .from(appAccess)
        .where(and(eq(appAccess.workspaceId, workspaceId), eq(appAccess.appId, app.id), eq(appAccess.personId, person.id), isNull(appAccess.removedAt)));
      if (existing) {
        throw new ValidationError(`They already have access to ${app.name}: mark that access removed first to record it again`);
      }
      await tx.insert(appAccess).values({id, workspaceId, appId: app.id, personId: person.id, note, source, addedBy: actor.name, addedByUserId: actor.userId ?? null});
      await recordAppEvent(tx, workspaceId, app.id, {
        action: AUDIT_ACTION.accessAdded,
        actor,
        fromValue: null,
        toValue: person.id,
        note: `Access recorded ${SOURCE_WORDS[source]}${person.isNew ? '; the person was added to People' : ''}`,
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ValidationError('They already have access to this application');
    }
    throw error;
  }
  return getAccess(db, workspaceId, id);
}

/**
 * Marks access removed (the app may be archived): who, when and why are kept, the row leaves the active list and stays
 * in the history. A repeat changes nothing and keeps the first who, when and why.
 */
export async function markAccessRemoved(
  db: AppDatabase,
  workspaceId: string,
  appId: string,
  accessId: string,
  input: {reason?: unknown},
  actor: Actor,
): Promise<AccessView> {
  const reason = atMost(requiredText(input.reason, 'reason'), ACCESS_NOTE_MAX_LENGTH, 'reason');
  await db.transaction(async (tx) => {
    const app = await findApp(tx, workspaceId, appId);
    const [row] = isUuid(accessId)
      ? await tx
          .select()
          .from(appAccess)
          .where(and(eq(appAccess.workspaceId, workspaceId), eq(appAccess.appId, app.id), eq(appAccess.id, accessId)))
          .for('update')
      : [];
    if (!row) {
      throw new NotFoundError('Access not found');
    }
    if (row.removedAt) {
      return;
    }
    await tx
      .update(appAccess)
      .set({removedAt: new Date(), removedBy: actor.name, removedByUserId: actor.userId ?? null, removalReason: reason})
      .where(eq(appAccess.id, row.id));
    await recordAppEvent(tx, workspaceId, app.id, {action: AUDIT_ACTION.accessRemoved, actor, fromValue: row.personId, toValue: null, note: reason});
  });
  return getAccess(db, workspaceId, accessId);
}

/** A person's active access, on every app (an archived one too: the access may still be there to remove). */
export async function activeAccessOf(db: AppDatabase, workspaceId: string, personId: string): Promise<AccessView[]> {
  return accessViews(db, workspaceId, and(eq(appAccess.personId, personId), isNull(appAccess.removedAt)));
}
