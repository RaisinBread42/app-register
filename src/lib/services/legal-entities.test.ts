import {count, eq, getTableName} from 'drizzle-orm';
import {beforeEach, describe, expect, it} from 'vitest';
import {
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  DEFAULT_ENTITY_TIME_ZONE,
  ENTITY_ACTION,
  ENTITY_RISK_PROFILE,
  ENTITY_ROLE,
  LICENCE_TYPE,
  MEMBER_ROLE,
  PERSON_STATUS,
  REGULATED_STATUS,
} from '@/lib/constants';
import {newId} from '@/lib/db/ids';
import * as schema from '@/lib/db/schema';
import {auditEvents, legalEntities, memberships, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR, userActor} from './actor';
import {
  archiveLegalEntity,
  assertEntityAccess,
  createLegalEntity,
  getLegalEntity,
  grantEntityRole,
  listLegalEntities,
  removeEntityRole,
  updateLegalEntity,
  type EntityCaller,
} from './legal-entities';
import {createPerson, updatePerson} from './people';
import {addUser, removeUser} from './users';

/** [93] CIMA legal entities and entity roles, in the service. Fictional names and example.test addresses only. */

const NOW = new Date('2026-12-05T14:00:00Z');
const PASSWORD = 'a long enough password';

describe('[93] CIMA legal entities', () => {
  let t: TestDb;
  let morgan: {id: string; actor: ReturnType<typeof userActor>; caller: EntityCaller};
  let rileyId: string;
  let priyaId: string;

  beforeEach(async () => {
    t = await createTestDb();
    const morganId = await addUser(t.db, t.workspaceId, {name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    morgan = {id: morganId, actor: userActor('Morgan Admin', morganId), caller: {userId: morganId, isTenantAdmin: true}};
    rileyId = await addUser(t.db, t.workspaceId, {name: 'Riley Member', email: 'riley@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    priyaId = (await createPerson(t.db, t.workspaceId, {name: 'Priya Natarajan', email: 'priya@example.test'})).id;
  });

  const harbourTrust = (extra: Record<string, unknown> = {}) =>
    createLegalEntity(t.db, t.workspaceId, {legalName: 'Harbour Trust Ltd', licenceType: LICENCE_TYPE.corporateServices, ...extra}, morgan.actor, morgan.id, NOW);
  const eventsAbout = async (subjectId: string) =>
    (await t.db.select().from(auditEvents).where(eq(auditEvents.subjectId, subjectId))).map((event) => [event.action, event.actor, event.fromValue, event.toValue, event.note]);

  it('AC1: a legal entity records its legal name, licence type, regulated status, reporting contacts from People, time zone (America/Cayman by default), risk profile, governing body and compliance owner; adding, changing and archiving it are each recorded in the audit trail', async () => {
    const entity = await harbourTrust({
      regulatedStatus: REGULATED_STATUS.regulated,
      riskProfile: ENTITY_RISK_PROFILE.medium,
      governingBody: 'Board of directors',
      reportingContactIds: [priyaId],
      complianceOwnerUserId: rileyId,
    });
    expect(entity).toMatchObject({
      legalName: 'Harbour Trust Ltd',
      licenceType: LICENCE_TYPE.corporateServices,
      regulatedStatus: REGULATED_STATUS.regulated,
      timeZone: DEFAULT_ENTITY_TIME_ZONE,
      riskProfile: ENTITY_RISK_PROFILE.medium,
      governingBody: 'Board of directors',
      reportingContacts: [{id: priyaId, name: 'Priya Natarajan'}],
      complianceOwners: [{id: rileyId, name: 'Riley Member'}],
      myRole: null,
      archivedAt: null,
    });
    const changed = await updateLegalEntity(t.db, t.workspaceId, entity.id, {riskProfile: ENTITY_RISK_PROFILE.high, timeZone: 'America/New_York'}, morgan.actor, morgan.caller, NOW);
    expect(changed).toMatchObject({riskProfile: ENTITY_RISK_PROFILE.high, timeZone: 'America/New_York', governingBody: 'Board of directors', reportingContacts: [{id: priyaId}]});
    const archived = await archiveLegalEntity(t.db, t.workspaceId, entity.id, morgan.actor, morgan.caller, NOW);
    expect(archived.archivedAt).toEqual(NOW);
    expect(await eventsAbout(entity.id)).toEqual([
      [AUDIT_ACTION.entityCreated, 'Morgan Admin', null, LICENCE_TYPE.corporateServices, null],
      [AUDIT_ACTION.entityChanged, 'Morgan Admin', null, null, 'timeZone, riskProfile'],
      [AUDIT_ACTION.entityArchived, 'Morgan Admin', null, null, null],
    ]);
    // The compliance owner's role was given in the same step, and is an audit event of its own: never a name or an email.
    const [granted] = await t.db.select().from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.entityRoleGranted));
    expect(granted).toMatchObject({subjectKind: AUDIT_SUBJECT.entityRole, toValue: ENTITY_ROLE.complianceOwner, note: null});
  });

  it('AC6: adding an entity in Cayman switches nothing on: only the entity, its reporting contacts, its compliance owner role and their audit events are written', async () => {
    const tables = Object.values(schema).filter((value) => typeof value === 'object' && value !== null && Symbol.for('drizzle:IsDrizzleTable') in value);
    const counts = async () =>
      Object.fromEntries(
        await Promise.all(
          tables.map(async (table) => {
            const [{n}] = await t.db.select({n: count()}).from(table as typeof workspaces);
            return [getTableName(table as typeof workspaces), n];
          }),
        ),
      );
    const before = await counts();
    await harbourTrust({reportingContactIds: [priyaId], complianceOwnerUserId: rileyId});
    const after = await counts();
    const grown = Object.fromEntries(Object.keys(after).filter((name) => after[name] !== before[name]).map((name) => [name, after[name] - before[name]]));
    expect(grown).toEqual({legal_entities: 1, legal_entity_contacts: 1, legal_entity_roles: 1, audit_events: 2});
  });

  it('a value nobody has recorded stays a gap, never a default; a bad time zone, an unknown licence type or a reporting contact who left, or a contact or compliance owner from another workspace, is refused', async () => {
    const bare = await harbourTrust();
    expect(bare).toMatchObject({regulatedStatus: null, riskProfile: null, governingBody: null, reportingContacts: [], complianceOwners: []});
    await expect(harbourTrust({timeZone: 'Cayman/Georgetown'})).rejects.toThrow(/IANA time zone/);
    await expect(harbourTrust({licenceType: 'hedge_fund'})).rejects.toThrow(/Licence type must be one of/);
    await expect(harbourTrust({legalName: 'Harbour\nTrust'})).rejects.toThrow(/one line/);
    await updatePerson(t.db, t.workspaceId, priyaId, {status: PERSON_STATUS.left, leftOn: '2026-11-30'});
    await expect(harbourTrust({reportingContactIds: [priyaId]})).rejects.toThrow(/active people in this workspace/);
    const elsewhere = newId();
    await t.db.insert(workspaces).values({id: elsewhere, name: 'Fabrikam', slug: 'fabrikam'});
    const theirs = (await createPerson(t.db, elsewhere, {name: 'Blake Other', email: 'blake@example.test'})).id;
    await expect(harbourTrust({reportingContactIds: [theirs]})).rejects.toThrow(/active people in this workspace/);
    const theirAdmin = await addUser(t.db, elsewhere, {name: 'Quinn Other', email: 'quinn@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    await expect(harbourTrust({complianceOwnerUserId: theirAdmin})).rejects.toThrow(/member of this workspace/);
    expect(await t.db.select().from(legalEntities)).toHaveLength(1);
  });

  it('an archived entity can still be read, with its history, but no longer changed', async () => {
    const entity = await harbourTrust();
    await archiveLegalEntity(t.db, t.workspaceId, entity.id, morgan.actor, morgan.caller, NOW);
    await expect(updateLegalEntity(t.db, t.workspaceId, entity.id, {governingBody: 'Board'}, morgan.actor, morgan.caller, NOW)).rejects.toThrow(/archived/);
    expect((await getLegalEntity(t.db, t.workspaceId, entity.id, null)).governingBody).toBeNull();
    // Archiving again records nothing more.
    await archiveLegalEntity(t.db, t.workspaceId, entity.id, morgan.actor, morgan.caller, NOW);
    expect((await eventsAbout(entity.id)).filter(([action]) => action === AUDIT_ACTION.entityArchived)).toHaveLength(1);
  });

  it('S02: someone removed from the workspace loses their entity roles at once, and rejoining does not bring them back', async () => {
    const entity = await harbourTrust();
    const role = await grantEntityRole(t.db, t.workspaceId, entity.id, {userId: rileyId, role: ENTITY_ROLE.contributor}, morgan.actor, morgan.caller, NOW);
    // One active role per person and entity: a second is refused until the first is removed.
    await expect(grantEntityRole(t.db, t.workspaceId, entity.id, {userId: rileyId, role: ENTITY_ROLE.readOnlyAuditor}, morgan.actor, morgan.caller, NOW)).rejects.toThrow(/already has a role/);
    const riley = {userId: rileyId, isTenantAdmin: false};
    expect((await listLegalEntities(t.db, t.workspaceId, riley)).map((row) => row.myRole)).toEqual([ENTITY_ROLE.contributor]);
    await removeUser(t.db, t.workspaceId, rileyId, morgan.actor, NOW);
    // Rejoining, as an accepted invitation would.
    await t.db.insert(memberships).values({id: newId(), workspaceId: t.workspaceId, userId: rileyId, role: MEMBER_ROLE.member});
    expect(await listLegalEntities(t.db, t.workspaceId, riley)).toEqual([]);
    await expect(assertEntityAccess(t.db, t.workspaceId, entity.id, riley, ENTITY_ACTION.read)).rejects.toThrow(/Legal entity not found/);
    expect(await eventsAbout(role.id)).toEqual([
      [AUDIT_ACTION.entityRoleGranted, 'Morgan Admin', null, ENTITY_ROLE.contributor, null],
      [AUDIT_ACTION.entityRoleRemoved, 'Morgan Admin', ENTITY_ROLE.contributor, null, null],
    ]);
    // Removing it again changes nothing.
    expect((await removeEntityRole(t.db, t.workspaceId, entity.id, role.id, morgan.actor, morgan.caller, NOW)).removedAt).not.toBeNull();
    expect(await eventsAbout(role.id)).toHaveLength(2);
  });
});
