import {eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it} from 'vitest';
import {APP_KIND, AUDIT_ACTION, RELATIONSHIP_TARGET, RELATIONSHIP_VERIFICATION} from '@/lib/constants';
import {appRelationships, auditEvents} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {archiveApp, createApp} from './apps';
import {createPerson} from './people';
import {addRelationship, listRelationships, removeRelationship} from './relationships';

/** [44] Verified relationships: how each is known is required, both directions show, and archiving keeps them. Fictional data only. */

const ACTOR = {name: 'Morgan Admin', keyId: null};

describe('[44] relationships', () => {
  let t: TestDb;
  let portal: string;
  let billing: string;

  beforeEach(async () => {
    t = await createTestDb();
    const avery = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    portal = (await createApp(t.db, t.workspaceId, {name: 'Customer Portal', kind: APP_KIND.inHouse, ownerId: avery.id})).id;
    billing = (await createApp(t.db, t.workspaceId, {name: 'Billing Service', kind: APP_KIND.inHouse, ownerId: avery.id})).id;
  });

  it('AC1: a relationship to another app, an API, a data store or a service says how it was verified; without that it is refused', async () => {
    const toApp = await addRelationship(t.db, t.workspaceId, portal, {targetKind: RELATIONSHIP_TARGET.app, targetAppId: billing, verification: RELATIONSHIP_VERIFICATION.person, description: 'Invoices page'}, ACTOR);
    expect(toApp).toMatchObject({targetName: 'Billing Service', verification: 'person', verifiedBy: 'Morgan Admin'});
    const toStore = await addRelationship(t.db, t.workspaceId, portal, {targetKind: RELATIONSHIP_TARGET.dataStore, targetName: 'Customer database', verification: RELATIONSHIP_VERIFICATION.source, sourceName: 'Architecture review 2026'}, ACTOR);
    expect(toStore).toMatchObject({targetKind: 'data_store', targetAppId: null, verification: 'source', verifiedBy: 'Architecture review 2026'});
    await expect(addRelationship(t.db, t.workspaceId, portal, {targetKind: RELATIONSHIP_TARGET.api, targetName: 'Maps API'}, ACTOR)).rejects.toThrow(/verification must be one of/);
    await expect(addRelationship(t.db, t.workspaceId, portal, {targetKind: RELATIONSHIP_TARGET.api, targetName: 'Maps API', verification: RELATIONSHIP_VERIFICATION.source}, ACTOR)).rejects.toThrow(/sourceName/);
    expect((await t.db.select().from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.relationshipAdded))).map((event) => event.note)).toEqual([
      'Depends on Billing Service (entered by a person)',
      'Depends on Customer database (imported from Architecture review 2026)',
    ]);
  }, 60_000);

  it('AC2: an app shows what it depends on and what depends on it; a removed relationship shows nowhere', async () => {
    const link = await addRelationship(t.db, t.workspaceId, portal, {targetKind: RELATIONSHIP_TARGET.app, targetAppId: billing, verification: RELATIONSHIP_VERIFICATION.person}, ACTOR);
    expect((await listRelationships(t.db, t.workspaceId, portal)).dependsOn.map((view) => view.targetName)).toEqual(['Billing Service']);
    expect((await listRelationships(t.db, t.workspaceId, billing)).usedBy.map((view) => view.appName)).toEqual(['Customer Portal']);
    await removeRelationship(t.db, t.workspaceId, portal, link.id, ACTOR);
    await removeRelationship(t.db, t.workspaceId, portal, link.id, ACTOR);
    expect(await listRelationships(t.db, t.workspaceId, billing)).toEqual({dependsOn: [], usedBy: []});
    expect(await t.db.select({removedAt: appRelationships.removedAt}).from(appRelationships)).toEqual([{removedAt: expect.any(Date)}]);
    expect(await t.db.select().from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.relationshipRemoved))).toHaveLength(1);
  }, 60_000);

  it('AC3: archiving an app keeps its relationships and their history, marked as archived where they point at it', async () => {
    await addRelationship(t.db, t.workspaceId, portal, {targetKind: RELATIONSHIP_TARGET.app, targetAppId: billing, verification: RELATIONSHIP_VERIFICATION.person}, ACTOR);
    await archiveApp(t.db, t.workspaceId, billing);
    expect((await listRelationships(t.db, t.workspaceId, portal)).dependsOn).toMatchObject([{targetName: 'Billing Service', isTargetArchived: true}]);
    expect((await listRelationships(t.db, t.workspaceId, billing)).usedBy.map((view) => view.appName)).toEqual(['Customer Portal']);
    await archiveApp(t.db, t.workspaceId, portal);
    expect((await listRelationships(t.db, t.workspaceId, portal)).dependsOn).toHaveLength(1);
    // An archived app's relationships are kept as they are: none can be added or removed until it is unarchived.
    await expect(addRelationship(t.db, t.workspaceId, portal, {targetKind: RELATIONSHIP_TARGET.service, targetName: 'Email', verification: RELATIONSHIP_VERIFICATION.person}, ACTOR)).rejects.toThrow(/App not found/);
  }, 60_000);

  it('an app cannot depend on itself or on an app of another workspace', async () => {
    await expect(addRelationship(t.db, t.workspaceId, portal, {targetKind: RELATIONSHIP_TARGET.app, targetAppId: portal, verification: RELATIONSHIP_VERIFICATION.person}, ACTOR)).rejects.toThrow(/itself/);
    const other = await createTestDb();
    const someone = await createPerson(other.db, other.workspaceId, {name: 'Somebody', email: 'else@example.test'});
    const elsewhere = (await createApp(other.db, other.workspaceId, {name: 'Elsewhere', kind: APP_KIND.saas, ownerId: someone.id})).id;
    await expect(addRelationship(t.db, t.workspaceId, portal, {targetKind: RELATIONSHIP_TARGET.app, targetAppId: elsewhere, verification: RELATIONSHIP_VERIFICATION.person}, ACTOR)).rejects.toThrow(/targetAppId/);
  }, 60_000);
});
