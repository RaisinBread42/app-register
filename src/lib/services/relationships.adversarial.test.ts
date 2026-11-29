import {eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it} from 'vitest';
import {APP_KIND, AUDIT_ACTION, HISTORY_CHANGE, RELATIONSHIP_TARGET, RELATIONSHIP_VERIFICATION} from '@/lib/constants';
import {appRelationships, auditEvents} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {apiKeyActor, type Actor} from './actor';
import {archiveApp, createApp, unarchiveApp} from './apps';
import {governanceHistory} from './governance-history';
import {createPerson} from './people';
import {addRelationship, listRelationships, removeRelationship} from './relationships';
import {exportWorkspace} from './workspace-export';

/**
 * ADV44 (adversarial) on the relationships service. Fictional data only.
 * Contract under test: issue [44] AC1-AC4, docs/api.md "Relationships ([44])", and the doc comments in
 * src/lib/services/relationships.ts.
 */

// A person by name only (as relationships.test.ts does): a real user id would need a users row.
const ACTOR: Actor = {name: 'Morgan Admin', keyId: null};
const AGENT = apiKeyActor('Inventory agent', '00000000-0000-4000-8000-000000000002');

describe('ADV44 relationships service (adversarial)', () => {
  let t: TestDb;
  let portal: string;
  let billing: string;
  let ownerId: string;

  beforeEach(async () => {
    t = await createTestDb();
    ownerId = (await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'})).id;
    portal = (await createApp(t.db, t.workspaceId, {name: 'Customer Portal', kind: APP_KIND.inHouse, ownerId})).id;
    billing = (await createApp(t.db, t.workspaceId, {name: 'Billing Service', kind: APP_KIND.inHouse, ownerId})).id;
  });

  const toBilling = (actor = ACTOR, extra: Record<string, unknown> = {}) =>
    addRelationship(t.db, t.workspaceId, portal, {targetKind: RELATIONSHIP_TARGET.app, targetAppId: billing, verification: RELATIONSHIP_VERIFICATION.person, ...extra}, actor);

  // --- Inputs -------------------------------------------------------------------------------------------------

  it('ADV44-1: a targetName or sourceName with control characters (newline, ESC, BEL, DEL) is refused, as in the source-sync name check it copies', async () => {
    const attempts = ['Maps\nAPI', 'Maps\u001b[31mAPI', 'Maps\u0007API', 'Maps\u007fAPI'];
    const accepted: string[] = [];
    for (const name of attempts) {
      const asTarget = await addRelationship(t.db, t.workspaceId, portal, {targetKind: RELATIONSHIP_TARGET.api, targetName: name, verification: RELATIONSHIP_VERIFICATION.person}, ACTOR).catch(() => null);
      if (asTarget) accepted.push(`targetName ${JSON.stringify(name)}`);
      const asSource = await addRelationship(t.db, t.workspaceId, portal, {targetKind: RELATIONSHIP_TARGET.api, targetName: 'Maps API', verification: RELATIONSHIP_VERIFICATION.source, sourceName: name}, ACTOR).catch(() => null);
      if (asSource) accepted.push(`sourceName ${JSON.stringify(name)}`);
    }
    expect(accepted).toEqual([]);
  }, 60_000);

  it('ADV44-2: boundaries hold: blank and 101-character names, 501-character descriptions and unknown verifications are refused', async () => {
    const add = (input: Record<string, unknown>) => addRelationship(t.db, t.workspaceId, portal, {targetKind: RELATIONSHIP_TARGET.service, targetName: 'Email', verification: RELATIONSHIP_VERIFICATION.person, ...input}, ACTOR);
    await expect(add({targetName: '   '})).rejects.toThrow(/targetName/);
    await expect(add({targetName: 'x'.repeat(101)})).rejects.toThrow(/targetName/);
    expect((await add({targetName: 'x'.repeat(100)})).targetName).toHaveLength(100);
    await expect(add({description: 'd'.repeat(501)})).rejects.toThrow(/description/);
    expect((await add({description: 'd'.repeat(500)})).description).toHaveLength(500);
    for (const verification of ['inferred', 'unverified', 'Person', '', null, ['person'], {}]) {
      await expect(add({verification})).rejects.toThrow(/verification must be one of/);
    }
    await expect(add({verification: RELATIONSHIP_VERIFICATION.source, sourceName: '  '})).rejects.toThrow(/sourceName/);
    await expect(add({targetKind: 'database'})).rejects.toThrow(/targetKind/);
  }, 60_000);

  // --- Verification ("entered by a person") ------------------------------------------------------------------

  it('ADV44-3: an API key (a script or agent, not a person) cannot record a relationship as "entered by a person"', async () => {
    const recorded = await toBilling(AGENT).catch(() => null);
    const [event] = await t.db.select({note: auditEvents.note, actor: auditEvents.actor}).from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.relationshipAdded));
    // AC1: "how it was verified: entered by a person, or imported from a source". An agent's guess must not read as a person's entry.
    expect({verification: recorded?.verification ?? null, note: event?.note ?? null}).toEqual({verification: null, note: null});
  }, 60_000);

  it('ADV44-4: a person who claims "imported from a source" is not recorded on the relationship; anyone can name any source', async () => {
    const claimed = await addRelationship(t.db, t.workspaceId, portal, {targetKind: RELATIONSHIP_TARGET.dataStore, targetName: 'Customer database', verification: RELATIONSHIP_VERIFICATION.source, sourceName: 'CMDB import'}, ACTOR);
    const [row] = await t.db.select().from(appRelationships).where(eq(appRelationships.id, claimed.id));
    // Undecided by the criteria: nothing was imported, yet the view says "Imported from CMDB import" and the row does not say who entered it.
    expect(claimed.verifiedBy).toBe('CMDB import');
    expect(JSON.stringify(row)).not.toContain('Morgan Admin');
  }, 60_000);

  // --- Duplicates and repeats -------------------------------------------------------------------------------

  it('ADV44-5 (decided: refused): the same target cannot be recorded twice while the first is in place; after removing it, it can', async () => {
    const first = await toBilling(ACTOR, {description: 'Invoices page'});
    await expect(toBilling(ACTOR, {description: 'Refunds'})).rejects.toThrow(/already depends on Billing Service/);
    await addRelationship(t.db, t.workspaceId, portal, {targetKind: RELATIONSHIP_TARGET.dataStore, targetName: 'Customer database', verification: RELATIONSHIP_VERIFICATION.person}, ACTOR);
    await expect(addRelationship(t.db, t.workspaceId, portal, {targetKind: RELATIONSHIP_TARGET.dataStore, targetName: 'customer DATABASE', verification: RELATIONSHIP_VERIFICATION.person}, ACTOR)).rejects.toThrow(/already depends on/);
    await removeRelationship(t.db, t.workspaceId, portal, first.id, ACTOR);
    await toBilling(ACTOR);
    expect((await listRelationships(t.db, t.workspaceId, billing)).usedBy.map((view) => view.appName)).toEqual(['Customer Portal']);
  }, 60_000);

  // --- Archive ------------------------------------------------------------------------------------------------

  it('ADV44-6: "An archived app\'s relationships cannot be changed until it is unarchived": none can be added to or removed from an archived target either', async () => {
    const before = await toBilling();
    await archiveApp(t.db, t.workspaceId, billing);
    const usedByBefore = (await listRelationships(t.db, t.workspaceId, billing)).usedBy.map((view) => view.id);
    const added = await toBilling().catch(() => null);
    const removed = await removeRelationship(t.db, t.workspaceId, portal, before.id, ACTOR).then(() => true).catch(() => false);
    const usedByAfter = (await listRelationships(t.db, t.workspaceId, billing)).usedBy.map((view) => view.id);
    expect({added: added !== null, removed, usedBy: usedByAfter}).toEqual({added: false, removed: false, usedBy: usedByBefore});
  }, 60_000);

  it('ADV44-7: on an active app\'s "Used by", an archived app that depends on it can be told apart from an active one', async () => {
    await toBilling();
    await archiveApp(t.db, t.workspaceId, portal);
    const [view] = (await listRelationships(t.db, t.workspaceId, billing)).usedBy;
    // The view marks only the target as archived (isTargetArchived is about Billing here); nothing says the dependant is archived.
    expect(Object.keys(view).filter((key) => /archiv/i.test(key) && key !== 'isTargetArchived')).not.toEqual([]);
  }, 60_000);

  it('ADV44-8: archive, unarchive: relationships and every audit event stay, and changes work again after unarchiving', async () => {
    const link = await toBilling();
    await archiveApp(t.db, t.workspaceId, portal);
    await expect(removeRelationship(t.db, t.workspaceId, portal, link.id, ACTOR)).rejects.toThrow(/App not found/);
    await unarchiveApp(t.db, t.workspaceId, portal);
    expect((await listRelationships(t.db, t.workspaceId, portal)).dependsOn.map((view) => view.id)).toEqual([link.id]);
    await removeRelationship(t.db, t.workspaceId, portal, link.id, ACTOR);
    const actions = (await t.db.select({action: auditEvents.action}).from(auditEvents).where(eq(auditEvents.appId, portal))).map((row) => row.action);
    expect(actions.filter((action) => action.startsWith('app.relationship')).sort()).toEqual([AUDIT_ACTION.relationshipAdded, AUDIT_ACTION.relationshipRemoved]);
  }, 60_000);

  // --- Isolation ---------------------------------------------------------------------------------------------

  it('ADV44-9: a relationship id of another app, or of another workspace, is not found; nothing changes', async () => {
    const link = await toBilling();
    await expect(removeRelationship(t.db, t.workspaceId, billing, link.id, ACTOR)).rejects.toThrow(/Relationship not found/);
    const other = await createTestDb();
    const someone = await createPerson(other.db, other.workspaceId, {name: 'Somebody', email: 'else@example.test'});
    const elsewhere = (await createApp(other.db, other.workspaceId, {name: 'Elsewhere', kind: APP_KIND.saas, ownerId: someone.id})).id;
    await expect(listRelationships(t.db, t.workspaceId, elsewhere)).rejects.toThrow(/App not found/);
    await expect(removeRelationship(t.db, t.workspaceId, elsewhere, link.id, ACTOR)).rejects.toThrow(/App not found/);
    expect((await t.db.select({removedAt: appRelationships.removedAt}).from(appRelationships))).toEqual([{removedAt: null}]);
  }, 60_000);

  // --- History and export --------------------------------------------------------------------------------------

  it('ADV44-10: governance history lists both events as relationship changes, filterable by change, and names nobody by email', async () => {
    const link = await toBilling();
    await removeRelationship(t.db, t.workspaceId, portal, link.id, ACTOR);
    const page = await governanceHistory(t.db, t.workspaceId, {change: HISTORY_CHANGE.relationship});
    expect(page.entries.map((entry) => entry.event.action).sort()).toEqual([AUDIT_ACTION.relationshipAdded, AUDIT_ACTION.relationshipRemoved].sort());
    expect(JSON.stringify(page)).not.toContain('@example.test');
  }, 60_000);

  it('ADV44-11: the workspace export holds every relationship, removed ones included', async () => {
    const link = await toBilling();
    await addRelationship(t.db, t.workspaceId, portal, {targetKind: RELATIONSHIP_TARGET.service, targetName: 'Email', verification: RELATIONSHIP_VERIFICATION.person}, ACTOR);
    await removeRelationship(t.db, t.workspaceId, portal, link.id, ACTOR);
    const zip = (await exportWorkspace(t.db, t.workspaceId, ACTOR)).toString('latin1');
    expect(zip).toContain('app_relationships.csv');
    expect(zip).toContain(link.id);
    expect(zip).toContain('Email');
  }, 60_000);
});
