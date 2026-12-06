import {cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {PGlite} from '@electric-sql/pglite';
import {drizzle} from 'drizzle-orm/pglite';
import {migrate} from 'drizzle-orm/pglite/migrator';
import {describe, expect, it} from 'vitest';
import {APP_CRITICALITY, APP_KIND, LICENCE_TYPE, RELATIONSHIP_TARGET, RELATIONSHIP_VERIFICATION} from '@/lib/constants';
import {seedDemoData} from '@/lib/seed/demo-seed';
import {archiveApp, createApp} from '@/lib/services/apps';
import {listEntityAssets, linkEntityAsset} from '@/lib/services/entity-assets';
import {createLegalEntity} from '@/lib/services/legal-entities';
import {createPerson} from '@/lib/services/people';
import {addRelationship, listRelationships} from '@/lib/services/relationships';
import {ensureDefaultWorkspace} from '@/lib/services/workspaces';
import {MIGRATIONS_FOLDER} from './client';
import * as schema from './schema';
import {createTestDb, type TestDb} from './test-db';

/**
 * [107] S04: the CIMA migrations (0041 on) run over a register that already holds applications, people and relationships
 * keep every row with its id, and the CIMA features then use those rows. The register is a database migrated to 0040
 * only, through a journal cut there, as an operator's database was before CIMA. The documented recovery is tested too:
 * the backup taken before migrating restores the register as it was, and locally, the rollback files run newest first
 * keep every row that is not a CIMA record. Fictional data only.
 */

const FIRST_CIMA_MIGRATION = '0041_cima_entities';
const ACTOR = {name: 'Morgan Admin', keyId: null};
const TENANT_ADMIN = {userId: null, isTenantAdmin: true};

/** The tables and their columns, by table. */
type Shape = Map<string, string[]>;

/** The CIMA migrations' hand-written rollbacks (drizzle/rollback), newest first, read from the journal so a new one is included. */
function cimaRollbacksNewestFirst(): string[] {
  const journal: {entries: {idx: number; tag: string}[]} = JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, 'meta', '_journal.json'), 'utf8'));
  const first = journal.entries.find((entry) => entry.tag === FIRST_CIMA_MIGRATION)!.idx;
  return journal.entries
    .filter((entry) => entry.idx >= first)
    .sort((a, b) => b.idx - a.idx)
    .map((entry) => readFileSync(path.join(MIGRATIONS_FOLDER, 'rollback', `${entry.tag}.down.sql`), 'utf8'));
}

async function rollBackCima(client: PGlite): Promise<void> {
  for (const rollback of cimaRollbacksNewestFirst()) {
    await client.exec(rollback);
  }
}

const migrateUp = (client: PGlite) => migrate(drizzle(client, {schema}), {migrationsFolder: MIGRATIONS_FOLDER});

/** A database migrated to 0040 only (the journal cut before the first CIMA migration), with its default workspace. */
async function preCimaDatabase(): Promise<TestDb> {
  const folder = mkdtempSync(path.join(tmpdir(), 'pre-cima-'));
  try {
    cpSync(MIGRATIONS_FOLDER, folder, {recursive: true});
    const journalPath = path.join(folder, 'meta', '_journal.json');
    const journal: {entries: {idx: number; tag: string}[]} = JSON.parse(readFileSync(journalPath, 'utf8'));
    const first = journal.entries.find((entry) => entry.tag === FIRST_CIMA_MIGRATION)!.idx;
    writeFileSync(journalPath, JSON.stringify({...journal, entries: journal.entries.filter((entry) => entry.idx < first)}));
    const client = new PGlite();
    const db = drizzle(client, {schema});
    await migrate(db, {migrationsFolder: folder});
    return {db, client, workspaceId: await ensureDefaultWorkspace(db)};
  } finally {
    rmSync(folder, {recursive: true, force: true});
  }
}

async function shapeOf(client: PGlite): Promise<Shape> {
  const {rows} = await client.query<{table_name: string; column_name: string}>(
    `select table_name, column_name from information_schema.columns where table_schema = 'public' order by table_name, ordinal_position`,
  );
  const shape: Shape = new Map();
  for (const row of rows) {
    shape.set(row.table_name, [...(shape.get(row.table_name) ?? []), row.column_name]);
  }
  return shape;
}

/** Every row of each table in `shape`, as text over the shape's columns, in order: what a migration or a recovery must keep. */
async function contents(client: PGlite, shape: Shape): Promise<Record<string, string[]>> {
  const result: Record<string, string[]> = {};
  for (const [table, columns] of shape) {
    const row = columns.map((column) => `"${column}"`).join(', ');
    result[table] = (await client.query<{row: string}>(`select row(${row})::text as row from "${table}" order by 1`)).rows.map((found) => found.row);
  }
  return result;
}

/** A register as it stood before CIMA: people, a critical and an archived app, and relationships between them. */
async function preCimaRegister(t: TestDb) {
  const ada = await createPerson(t.db, t.workspaceId, {name: 'Ada Owner', email: 'ada@example.test'});
  const portal = (await createApp(t.db, t.workspaceId, {name: 'Harbour Portal', kind: APP_KIND.inHouse, ownerId: ada.id, criticality: APP_CRITICALITY.critical})).id;
  const billing = (await createApp(t.db, t.workspaceId, {name: 'Harbour Billing', kind: APP_KIND.saas, ownerId: ada.id})).id;
  const fax = (await createApp(t.db, t.workspaceId, {name: 'Old Fax Gateway', kind: APP_KIND.saas, ownerId: ada.id})).id;
  const toApp = await addRelationship(t.db, t.workspaceId, portal, {targetKind: RELATIONSHIP_TARGET.app, targetAppId: billing, verification: RELATIONSHIP_VERIFICATION.person, description: 'Invoices page'}, ACTOR);
  const toStore = await addRelationship(t.db, t.workspaceId, portal, {targetKind: RELATIONSHIP_TARGET.dataStore, targetName: 'Client database', verification: RELATIONSHIP_VERIFICATION.source, sourceName: 'Architecture review 2026'}, ACTOR);
  await addRelationship(t.db, t.workspaceId, fax, {targetKind: RELATIONSHIP_TARGET.app, targetAppId: portal, verification: RELATIONSHIP_VERIFICATION.person}, ACTOR);
  await archiveApp(t.db, t.workspaceId, fax, ACTOR);
  return {portal, billing, fax, relationships: [toApp.id, toStore.id]};
}

describe('[107] S04 CIMA migrations on an existing register', () => {
  it('S04: migrating a register that already holds data to the CIMA schema keeps every row and id, every app relationship, and the CIMA features use those apps', async () => {
    const t = await preCimaDatabase();
    try {
      const preCima = await shapeOf(t.client);
      expect([...preCima.keys()]).not.toContain('legal_entities');
      const register = await preCimaRegister(t);
      const before = await contents(t.client, preCima);
      expect(before.app_relationships).toHaveLength(3);

      await migrateUp(t.client);
      expect(await contents(t.client, preCima)).toEqual(before);
      const {dependsOn} = await listRelationships(t.db, t.workspaceId, register.portal);
      expect(dependsOn.map((relationship) => relationship.id).sort()).toEqual([...register.relationships].sort());

      // The CIMA features take the apps as they are, by their ids; the archived one stays out.
      const entity = await createLegalEntity(t.db, t.workspaceId, {legalName: 'Harbour Trust Ltd', licenceType: LICENCE_TYPE.corporateServices}, ACTOR, null);
      await linkEntityAsset(t.db, t.workspaceId, entity.id, {appId: register.portal, businessFunction: 'Client portal'}, ACTOR, TENANT_ADMIN);
      await expect(linkEntityAsset(t.db, t.workspaceId, entity.id, {appId: register.fax, businessFunction: 'Fax relay'}, ACTOR, TENANT_ADMIN)).rejects.toThrow(/archived/);
      expect((await listEntityAssets(t.db, t.workspaceId, entity.id)).assets.map((asset) => asset.app.id)).toEqual([register.portal]);
    } finally {
      await t.client.close();
    }
  }, 60_000);

  it('S04 recovery: restoring the backup taken before migrating gives back the register as it was, and migrating that copy again keeps it', async () => {
    const t = await preCimaDatabase();
    let restored: PGlite | undefined;
    try {
      const preCima = await shapeOf(t.client);
      await preCimaRegister(t);
      const before = await contents(t.client, preCima);
      const backup = await t.client.dumpDataDir('none');
      await migrateUp(t.client);

      restored = new PGlite({loadDataDir: backup});
      expect(await shapeOf(restored)).toEqual(preCima);
      expect(await contents(restored, preCima)).toEqual(before);
      await migrateUp(restored);
      expect(await contents(restored, preCima)).toEqual(before);
      expect(await shapeOf(restored)).toEqual(await shapeOf(t.client));
    } finally {
      await restored?.close();
      await t.client.close();
    }
  }, 60_000);

  it('edge: locally, the rollback files run newest first on a database the CIMA demo filled give back the tables and columns of 0040 and keep every application, person, relationship and audit event; applying the migrations again is then refused as a whole, so such a database is recovered from its backup', async () => {
    const real0040 = await preCimaDatabase();
    const preCima = await shapeOf(real0040.client);
    await real0040.client.close();
    const t = await createTestDb();
    await seedDemoData(t.db, t.workspaceId);
    const before = await contents(t.client, preCima);
    expect(before.apps.length).toBeGreaterThan(0);
    const backup = await t.client.dumpDataDir('none');

    await rollBackCima(t.client);
    expect(await shapeOf(t.client)).toEqual(preCima);
    expect(await contents(t.client, preCima)).toEqual(before);
    // 0041 sets the audit check to its own actions; the kept events of later CIMA actions fail it, so nothing is applied
    // (docs/compliance/cima/migration-notes.md).
    await expect(migrateUp(t.client)).rejects.toMatchObject({cause: {constraint: 'audit_events_action_allowed'}});
    expect(await shapeOf(t.client)).toEqual(preCima);
    expect(await contents(t.client, preCima)).toEqual(before);

    const restored = new PGlite({loadDataDir: backup});
    try {
      expect(await contents(restored, preCima)).toEqual(before);
      await migrateUp(restored);
    } finally {
      await restored.close();
    }
  }, 60_000);
});
