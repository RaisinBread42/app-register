import {and, asc, eq, inArray, isNull, sql} from 'drizzle-orm';
import {
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  DEFAULT_ENTITY_TIME_ZONE,
  ENTITY_ACTION,
  ENTITY_CONTACTS_MAX,
  ENTITY_RISK_PROFILES,
  ENTITY_ROLE,
  ENTITY_ROLES,
  GOVERNING_BODY_MAX_LENGTH,
  LEGAL_NAME_MAX_LENGTH,
  LICENCE_TYPES,
  PERSON_STATUS,
  REGULATED_STATUSES,
  mayOnEntity,
  type AuditAction,
  type EntityAction,
  type EntityRiskProfile,
  type EntityRole,
  type LicenceType,
  type RegulatedStatus,
} from '@/lib/constants';
import {canonicalTimeZone, todayIn} from '@/lib/contract-dates';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {auditEvents, legalEntities, legalEntityContacts, legalEntityRoles, memberships, people, users} from '@/lib/db/schema';
import {actorColumns, type Actor} from './actor';
import {ForbiddenError, NotFoundError, ValidationError, isUniqueViolation} from './errors';
import {optionalLine} from './validation';
import {assertNoDemoData} from './workspaces';

/**
 * [93] CIMA legal entities and the roles people hold on them (spec F01, §5; C1, C2, C9). A workspace Admin is the tenant
 * admin of every entity in the workspace; anyone else sees an entity only with a role on it, and a role whose holder is
 * no longer a member of the workspace grants nothing. Adding, changing and archiving an entity, and giving or removing a
 * role, are each an audit event. Nothing is switched on for an entity because it is in Cayman: adding one writes the
 * entity, its contacts, its compliance owner's role and the audit events, and nothing else.
 */

/** Who asks: a tenant admin (a workspace Admin, or an unrestricted API key), or a signed-in person, by their entity roles. */
export type EntityCaller = {userId: string | null; isTenantAdmin: boolean};

export type NamedRef = {id: string; name: string};

export type LegalEntityView = {
  id: string;
  legalName: string;
  licenceType: LicenceType;
  regulatedStatus: RegulatedStatus | null;
  timeZone: string;
  riskProfile: EntityRiskProfile | null;
  governingBody: string | null;
  /** From People, by name only. */
  reportingContacts: NamedRef[];
  /** The people holding the compliance owner role, by name only; none is a gap. */
  complianceOwners: NamedRef[];
  /** The caller's own role on the entity; null for a tenant admin without one. */
  myRole: EntityRole | null;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type EntityRoleView = {id: string; user: NamedRef; role: EntityRole; createdAt: Date; removedAt: Date | null};

type EntityInput = {
  legalName?: unknown;
  licenceType?: unknown;
  regulatedStatus?: unknown;
  timeZone?: unknown;
  riskProfile?: unknown;
  governingBody?: unknown;
  reportingContactIds?: unknown;
};

/** Someone with no role on an entity gets exactly what an unknown id gets. */
const ENTITY_NOT_FOUND = 'Legal entity not found';
const ROLE_NOT_FOUND = 'Role not found';
/** The entity access check as a write makes it, inside its own transaction. */
const IN_WRITE = {isLocked: true};
/** The profile fields a change can touch, by their API names, in the order the audit note lists them. */
const PROFILE_FIELDS = ['legalName', 'licenceType', 'regulatedStatus', 'timeZone', 'riskProfile', 'governingBody', 'reportingContactIds'] as const;
type ProfileField = (typeof PROFILE_FIELDS)[number];
type Profile = {
  legalName: string;
  licenceType: LicenceType;
  regulatedStatus: RegulatedStatus | null;
  timeZone: string;
  riskProfile: EntityRiskProfile | null;
  governingBody: string | null;
  reportingContactIds: string[];
};

/** The profile's own columns: the reporting contacts live in a table of their own. */
function entityColumns({legalName, licenceType, regulatedStatus, timeZone, riskProfile, governingBody}: Profile) {
  return {legalName, licenceType, regulatedStatus, timeZone, riskProfile, governingBody};
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new ValidationError(`${label} must be one of: ${allowed.join(', ')}`);
  }
  return value as T;
}

const nullOrOneOf = <T extends string>(value: unknown, allowed: readonly T[], label: string): T | null =>
  value === null || value === undefined || value === '' ? null : oneOf(value, allowed, label);

function legalName(value: unknown): string {
  const name = optionalLine(value, 'legal name', LEGAL_NAME_MAX_LENGTH);
  if (!name) {
    throw new ValidationError('Legal name is required');
  }
  return name;
}

function timeZone(value: unknown): string {
  if (value === undefined || value === null || value === '') {
    return DEFAULT_ENTITY_TIME_ZONE;
  }
  const zone = typeof value === 'string' ? canonicalTimeZone(value) : null;
  if (!zone) {
    throw new ValidationError('Time zone must be an IANA time zone, such as America/Cayman');
  }
  return zone;
}

function contactIds(value: unknown): string[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value) || value.some((id) => typeof id !== 'string' || !isUuid(id))) {
    throw new ValidationError('Reporting contacts must be a list of people ids');
  }
  // An id in upper case is the same person: compared and stored in lower case, and named twice it counts once.
  const ids = [...new Set((value as string[]).map((id) => id.toLowerCase()))];
  if (ids.length > ENTITY_CONTACTS_MAX) {
    throw new ValidationError(`An entity names at most ${ENTITY_CONTACTS_MAX} reporting contacts`);
  }
  return ids;
}

/** A new entity's profile from `input`; a value left out is a gap (null), or America/Cayman for the time zone. */
function newProfile(input: EntityInput): Profile {
  return {
    legalName: legalName(input.legalName),
    licenceType: oneOf(input.licenceType, LICENCE_TYPES, 'Licence type'),
    regulatedStatus: nullOrOneOf(input.regulatedStatus, REGULATED_STATUSES, 'Regulated status'),
    timeZone: timeZone(input.timeZone),
    riskProfile: nullOrOneOf(input.riskProfile, ENTITY_RISK_PROFILES, 'Risk profile'),
    governingBody: optionalLine(input.governingBody, 'governing body', GOVERNING_BODY_MAX_LENGTH),
    reportingContactIds: contactIds(input.reportingContactIds),
  };
}


/**
 * A reporting contact being added is an active person of this workspace (locked until the write commits, as app owners
 * are). One already on the entity who has since left is not checked again: they stay until someone removes them.
 */
async function assertContacts(tx: AppDatabase, workspaceId: string, personIds: string[]): Promise<void> {
  if (personIds.length === 0) {
    return;
  }
  const found = await tx
    .select({id: people.id})
    .from(people)
    .where(and(eq(people.workspaceId, workspaceId), eq(people.status, PERSON_STATUS.active), inArray(people.id, personIds)))
    .for('share');
  if (found.length !== personIds.length) {
    throw new ValidationError('Reporting contacts must be active people in this workspace');
  }
}

/** The user's membership of this workspace, share-locked until the transaction ends: the first lock (LOCK ORDER). */
async function lockedMemberId(tx: AppDatabase, workspaceId: string, userId: string): Promise<string | null> {
  const [member] = await tx
    .select({userId: memberships.userId})
    .from(memberships)
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, userId)))
    .for('share');
  return member?.userId ?? null;
}

/**
 * A user who is a member of this workspace: only they can hold a role on its entities. Their membership row stays locked
 * until the write commits, so removing them from the workspace waits for the role, then ends it (S02).
 */
async function assertMember(tx: AppDatabase, workspaceId: string, userId: unknown): Promise<string> {
  const memberId = typeof userId === 'string' && isUuid(userId) ? await lockedMemberId(tx, workspaceId, userId) : null;
  if (!memberId) {
    throw new ValidationError('userId must be a member of this workspace');
  }
  return memberId;
}

async function recordEvent(
  tx: AppDatabase,
  workspaceId: string,
  event: {action: AuditAction; subjectKind: typeof AUDIT_SUBJECT.legalEntity | typeof AUDIT_SUBJECT.entityRole; subjectId: string; fromValue?: string | null; toValue?: string | null; note?: string | null},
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

/** The holder's active role on the entity; never one held by someone who has left the workspace. */
const activeRole = () =>
  and(isNull(legalEntityRoles.removedAt), eq(memberships.workspaceId, legalEntityRoles.workspaceId), eq(memberships.userId, legalEntityRoles.userId));

/** Locked, the holder's membership row and then their role row stay as read until the transaction ends (LOCK ORDER). */
async function roleOf(db: AppDatabase, workspaceId: string, entityId: string, userId: string, isLocked: boolean): Promise<EntityRole | null> {
  if (isLocked && !(await lockedMemberId(db, workspaceId, userId))) {
    return null;
  }
  const query = db
    .select({role: legalEntityRoles.role})
    .from(legalEntityRoles)
    .innerJoin(memberships, activeRole())
    .where(and(eq(legalEntityRoles.workspaceId, workspaceId), eq(legalEntityRoles.entityId, entityId), eq(legalEntityRoles.userId, userId)));
  const [row] = isLocked ? await query.for('share', {of: legalEntityRoles}) : await query;
  return row?.role ?? null;
}

/**
 * [93] S01, S02: the check every CIMA route makes on the server, through `handle()`'s `entity` option. The entity must be
 * in this workspace; a tenant admin may then do anything, anyone else needs a role on it that allows `action`. No role at
 * all reads exactly like an unknown id (404), so a guessed id tells nothing; a role that does not allow it is a 403.
 * Every write makes it again inside its own transaction, `isLocked`: a role removed while the request was in flight
 * either waits for the write to commit or refuses it, with the same 404.
 *
 * LOCK ORDER, for every CIMA write and for removing someone from the workspace: their membership row, then their role
 * row, then the entity row. Taking them in one order means two requests never wait on each other (no deadlock).
 */
export async function assertEntityAccess(
  db: AppDatabase,
  workspaceId: string,
  entityId: string,
  caller: EntityCaller,
  action: EntityAction,
  {isLocked = false}: {isLocked?: boolean} = {},
): Promise<void> {
  const [entity] = isUuid(entityId)
    ? await db.select({id: legalEntities.id}).from(legalEntities).where(and(eq(legalEntities.workspaceId, workspaceId), eq(legalEntities.id, entityId)))
    : [];
  if (!entity) {
    throw new NotFoundError(ENTITY_NOT_FOUND);
  }
  if (caller.isTenantAdmin) {
    return;
  }
  const role = caller.userId ? await roleOf(db, workspaceId, entityId, caller.userId, isLocked) : null;
  if (!role) {
    throw new NotFoundError(ENTITY_NOT_FOUND);
  }
  if (!mayOnEntity(action, role, false)) {
    throw new ForbiddenError('Your role on this legal entity does not allow that');
  }
}

/** The caller may record (or do `action`) on the entity, checked again and locked in this transaction, and the entity is not archived. */
export async function assertMayRecord(tx: AppDatabase, workspaceId: string, entityId: string, caller: EntityCaller, action: EntityAction = ENTITY_ACTION.record): Promise<void> {
  await assertEntityAccess(tx, workspaceId, entityId, caller, action, IN_WRITE);
  const [entity] = await tx.select({archivedAt: legalEntities.archivedAt}).from(legalEntities).where(eq(legalEntities.id, entityId)).for('share');
  if (entity?.archivedAt) {
    throw new ValidationError('This legal entity is archived: its records can no longer be changed');
  }
}

/** [99] Today in the entity's time zone (YYYY-MM-DD): its review dates, due dates and exception expiries are its own days. */
export async function entityToday(db: AppDatabase, workspaceId: string, entityId: string, now: Date): Promise<string> {
  const [entity] = await db.select({timeZone: legalEntities.timeZone}).from(legalEntities).where(and(eq(legalEntities.workspaceId, workspaceId), eq(legalEntities.id, entityId)));
  return todayIn(entity?.timeZone ?? DEFAULT_ENTITY_TIME_ZONE, now);
}

/** The entities as their views, in the order given, with the caller's role on each. */
async function entityViews(db: AppDatabase, workspaceId: string, rows: (typeof legalEntities.$inferSelect)[], userId: string | null): Promise<LegalEntityView[]> {
  const ids = rows.map((row) => row.id);
  if (ids.length === 0) {
    return [];
  }
  const [contacts, roles] = await Promise.all([
    db
      .select({entityId: legalEntityContacts.entityId, id: people.id, name: people.name})
      .from(legalEntityContacts)
      .innerJoin(people, and(eq(people.id, legalEntityContacts.personId), eq(people.workspaceId, legalEntityContacts.workspaceId)))
      .where(and(eq(legalEntityContacts.workspaceId, workspaceId), inArray(legalEntityContacts.entityId, ids)))
      .orderBy(asc(people.name), asc(people.id)),
    db
      .select({entityId: legalEntityRoles.entityId, userId: legalEntityRoles.userId, name: users.name, role: legalEntityRoles.role})
      .from(legalEntityRoles)
      .innerJoin(memberships, activeRole())
      .innerJoin(users, eq(users.id, legalEntityRoles.userId))
      .where(and(eq(legalEntityRoles.workspaceId, workspaceId), inArray(legalEntityRoles.entityId, ids)))
      .orderBy(asc(users.name), asc(users.id)),
  ]);
  return rows.map((row) => ({
    id: row.id,
    legalName: row.legalName,
    licenceType: row.licenceType,
    regulatedStatus: row.regulatedStatus,
    timeZone: row.timeZone,
    riskProfile: row.riskProfile,
    governingBody: row.governingBody,
    reportingContacts: contacts.filter((contact) => contact.entityId === row.id).map(({id, name}) => ({id, name})),
    complianceOwners: roles.filter((role) => role.entityId === row.id && role.role === ENTITY_ROLE.complianceOwner).map(({userId: id, name}) => ({id, name})),
    myRole: roles.find((role) => role.entityId === row.id && role.userId === userId)?.role ?? null,
    archivedAt: row.archivedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}

/** One entity of this workspace, with the role `userId` holds on it. Callers check access first (assertEntityAccess). */
export async function getLegalEntity(db: AppDatabase, workspaceId: string, id: string, userId: string | null): Promise<LegalEntityView> {
  const rows = isUuid(id) ? await db.select().from(legalEntities).where(and(eq(legalEntities.workspaceId, workspaceId), eq(legalEntities.id, id))) : [];
  if (rows.length === 0) {
    throw new NotFoundError(ENTITY_NOT_FOUND);
  }
  return (await entityViews(db, workspaceId, rows, userId))[0];
}

/** The entities the caller can see: every one for a tenant admin, else those they hold a role on. Active first, then by name. */
export async function listLegalEntities(db: AppDatabase, workspaceId: string, caller: EntityCaller): Promise<LegalEntityView[]> {
  const order = [sql`${legalEntities.archivedAt} is not null`, asc(legalEntities.legalName), asc(legalEntities.id)];
  const rows = caller.isTenantAdmin
    ? await db.select().from(legalEntities).where(eq(legalEntities.workspaceId, workspaceId)).orderBy(...order)
    : caller.userId
      ? (
          await db
            .select({entity: legalEntities})
            .from(legalEntities)
            .innerJoin(legalEntityRoles, and(eq(legalEntityRoles.entityId, legalEntities.id), eq(legalEntityRoles.userId, caller.userId)))
            .innerJoin(memberships, activeRole())
            .where(eq(legalEntities.workspaceId, workspaceId))
            .orderBy(...order)
        ).map(({entity}) => entity)
      : [];
  return entityViews(db, workspaceId, rows, caller.userId);
}

/** [107] Why no legal entity can be added while the workspace holds demo data. */
export const DEMO_DATA_NO_ENTITY = 'This workspace holds demo data: remove it first (on the Overview), so your own legal entities never mix with it.';

/**
 * A tenant admin adds an entity (AC1). Its time zone is America/Cayman unless given (C9); `complianceOwnerUserId`, a
 * member of the workspace, gets the compliance owner role. Nothing else is applied to it (AC6). [107] Refused while the
 * workspace holds demo data, as a new application or person is ([38] D14), with its own reason.
 */
export async function createLegalEntity(
  db: AppDatabase,
  workspaceId: string,
  input: EntityInput & {complianceOwnerUserId?: unknown},
  actor: Actor,
  callerUserId: string | null,
  now = new Date(),
): Promise<LegalEntityView> {
  const profile = newProfile(input);
  const id = newId();
  await db.transaction(async (tx) => {
    await assertNoDemoData(tx, workspaceId, DEMO_DATA_NO_ENTITY);
    await assertContacts(tx, workspaceId, profile.reportingContactIds);
    const ownerId = input.complianceOwnerUserId === undefined || input.complianceOwnerUserId === null ? null : await assertMember(tx, workspaceId, input.complianceOwnerUserId);
    await tx.insert(legalEntities).values({id, workspaceId, ...entityColumns(profile), createdAt: now, updatedAt: now});
    await insertContacts(tx, workspaceId, id, profile.reportingContactIds);
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.entityCreated, subjectKind: AUDIT_SUBJECT.legalEntity, subjectId: id, toValue: profile.licenceType}, actor, now);
    if (ownerId) {
      await insertRole(tx, workspaceId, id, ownerId, ENTITY_ROLE.complianceOwner, actor, now);
    }
  });
  return getLegalEntity(db, workspaceId, id, callerUserId);
}

async function insertContacts(tx: AppDatabase, workspaceId: string, entityId: string, personIds: string[]): Promise<void> {
  if (personIds.length > 0) {
    await tx.insert(legalEntityContacts).values(personIds.map((personId) => ({id: newId(), workspaceId, entityId, personId})));
  }
}

/** The fields whose value differs, by API name; contacts compare as sets. */
function changedFields(before: Profile, after: Profile): ProfileField[] {
  const same = (field: ProfileField) =>
    field === 'reportingContactIds'
      ? before.reportingContactIds.length === after.reportingContactIds.length && after.reportingContactIds.every((id) => before.reportingContactIds.includes(id))
      : before[field] === after[field];
  return PROFILE_FIELDS.filter((field) => !same(field));
}

/**
 * The compliance owner or a tenant admin changes the profile (AC1): only the fields sent change, and the audit note
 * names the fields, never their values. An archived entity cannot be changed. Sending what is already there records nothing.
 */
export async function updateLegalEntity(db: AppDatabase, workspaceId: string, id: string, input: EntityInput, actor: Actor, caller: EntityCaller, now = new Date()): Promise<LegalEntityView> {
  await db.transaction(async (tx) => {
    await assertEntityAccess(tx, workspaceId, id, caller, ENTITY_ACTION.manage, IN_WRITE);
    const [row] = await tx
      .select()
      .from(legalEntities)
      .where(and(eq(legalEntities.workspaceId, workspaceId), eq(legalEntities.id, id)))
      .for('no key update');
    if (!row) {
      throw new NotFoundError(ENTITY_NOT_FOUND);
    }
    if (row.archivedAt) {
      throw new ValidationError('This legal entity is archived: it can no longer be changed');
    }
    const contacts = await tx.select({personId: legalEntityContacts.personId}).from(legalEntityContacts).where(eq(legalEntityContacts.entityId, id));
    const before: Profile = {...row, reportingContactIds: contacts.map((contact) => contact.personId)};
    // Each field sent is read as for a new entity; a field left out keeps its value.
    const after = newProfile({...before, ...input});
    const changed = changedFields(before, after);
    if (changed.length === 0) {
      return;
    }
    if (changed.includes('reportingContactIds')) {
      await assertContacts(tx, workspaceId, after.reportingContactIds.filter((personId) => !before.reportingContactIds.includes(personId)));
      await tx.delete(legalEntityContacts).where(eq(legalEntityContacts.entityId, id));
      await insertContacts(tx, workspaceId, id, after.reportingContactIds);
    }
    await tx.update(legalEntities).set({...entityColumns(after), updatedAt: now}).where(eq(legalEntities.id, id));
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.entityChanged, subjectKind: AUDIT_SUBJECT.legalEntity, subjectId: id, note: changed.join(', ')}, actor, now);
  });
  return getLegalEntity(db, workspaceId, id, caller.userId);
}

/** A tenant admin archives an entity (AC1): it stays, read-only, with its history. Archiving it again records nothing. */
export async function archiveLegalEntity(db: AppDatabase, workspaceId: string, id: string, actor: Actor, caller: EntityCaller, now = new Date()): Promise<LegalEntityView> {
  await db.transaction(async (tx) => {
    await assertEntityAccess(tx, workspaceId, id, caller, ENTITY_ACTION.manage, IN_WRITE);
    const [archived] = await tx
      .update(legalEntities)
      .set({archivedAt: now, updatedAt: now})
      .where(and(eq(legalEntities.workspaceId, workspaceId), eq(legalEntities.id, id), isNull(legalEntities.archivedAt)))
      .returning({id: legalEntities.id});
    if (archived) {
      await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.entityArchived, subjectKind: AUDIT_SUBJECT.legalEntity, subjectId: id}, actor, now);
    }
  });
  return getLegalEntity(db, workspaceId, id, caller.userId);
}

const roleColumns = {
  id: legalEntityRoles.id,
  user: {id: users.id, name: users.name},
  role: legalEntityRoles.role,
  createdAt: legalEntityRoles.createdAt,
  removedAt: legalEntityRoles.removedAt,
};

/** The active roles on an entity, by holder name (never an email). */
export async function listEntityRoles(db: AppDatabase, workspaceId: string, entityId: string): Promise<EntityRoleView[]> {
  return db
    .select(roleColumns)
    .from(legalEntityRoles)
    .innerJoin(memberships, activeRole())
    .innerJoin(users, eq(users.id, legalEntityRoles.userId))
    .where(and(eq(legalEntityRoles.workspaceId, workspaceId), eq(legalEntityRoles.entityId, entityId)))
    .orderBy(asc(users.name), asc(legalEntityRoles.id));
}

/** One role on an entity of this workspace, active or removed. */
export async function getEntityRole(db: AppDatabase, workspaceId: string, roleId: string, entityId?: string): Promise<EntityRoleView> {
  const [row] = isUuid(roleId)
    ? await db
        .select(roleColumns)
        .from(legalEntityRoles)
        .innerJoin(users, eq(users.id, legalEntityRoles.userId))
        .where(and(eq(legalEntityRoles.workspaceId, workspaceId), eq(legalEntityRoles.id, roleId), entityId ? eq(legalEntityRoles.entityId, entityId) : undefined))
    : [];
  if (!row) {
    throw new NotFoundError(ROLE_NOT_FOUND);
  }
  return row;
}

async function insertRole(tx: AppDatabase, workspaceId: string, entityId: string, userId: string, role: EntityRole, actor: Actor, now: Date): Promise<string> {
  const id = newId();
  try {
    await tx.insert(legalEntityRoles).values({id, workspaceId, entityId, userId, role, createdAt: now});
  } catch (error) {
    throw isUniqueViolation(error) ? new ValidationError('That person already has a role on this legal entity: remove it first') : error;
  }
  await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.entityRoleGranted, subjectKind: AUDIT_SUBJECT.entityRole, subjectId: id, toValue: role}, actor, now);
  return id;
}

/** A tenant admin gives a member of the workspace a role on the entity (AC2); one active role per person and entity. */
export async function grantEntityRole(
  db: AppDatabase,
  workspaceId: string,
  entityId: string,
  input: {userId?: unknown; role?: unknown},
  actor: Actor,
  caller: EntityCaller,
  now = new Date(),
): Promise<EntityRoleView> {
  const role = oneOf(input.role, ENTITY_ROLES, 'role');
  const id = await db.transaction(async (tx) => {
    await assertEntityAccess(tx, workspaceId, entityId, caller, ENTITY_ACTION.manage, IN_WRITE);
    return insertRole(tx, workspaceId, entityId, await assertMember(tx, workspaceId, input.userId), role, actor, now);
  });
  return getEntityRole(db, workspaceId, id);
}

/** A tenant admin removes a role: it stops granting anything at once and stays as history. Removing it again records nothing. */
export async function removeEntityRole(db: AppDatabase, workspaceId: string, entityId: string, roleId: string, actor: Actor, caller: EntityCaller, now = new Date()): Promise<EntityRoleView> {
  await getEntityRole(db, workspaceId, roleId, entityId);
  await db.transaction(async (tx) => {
    await assertEntityAccess(tx, workspaceId, entityId, caller, ENTITY_ACTION.manage, IN_WRITE);
    const [removed] = await tx
      .update(legalEntityRoles)
      .set({removedAt: now})
      .where(and(eq(legalEntityRoles.id, roleId), isNull(legalEntityRoles.removedAt)))
      .returning({role: legalEntityRoles.role});
    if (removed) {
      await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.entityRoleRemoved, subjectKind: AUDIT_SUBJECT.entityRole, subjectId: roleId, fromValue: removed.role}, actor, now);
    }
  });
  return getEntityRole(db, workspaceId, roleId, entityId);
}

/**
 * [93] Ends every entity role a person holds in this workspace, each an audit event: called in the same transaction that
 * removes them from the workspace, so their roles never come back on their own, even if they rejoin.
 */
export async function removeRolesOfUser(tx: AppDatabase, workspaceId: string, userId: string, actor: Actor, now: Date): Promise<void> {
  const removed = await tx
    .update(legalEntityRoles)
    .set({removedAt: now})
    .where(and(eq(legalEntityRoles.workspaceId, workspaceId), eq(legalEntityRoles.userId, userId), isNull(legalEntityRoles.removedAt)))
    .returning({id: legalEntityRoles.id, role: legalEntityRoles.role});
  for (const {id, role} of removed) {
    await recordEvent(tx, workspaceId, {action: AUDIT_ACTION.entityRoleRemoved, subjectKind: AUDIT_SUBJECT.entityRole, subjectId: id, fromValue: role}, actor, now);
  }
}
