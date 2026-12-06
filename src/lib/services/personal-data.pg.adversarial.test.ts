import v8 from 'node:v8';
import vm from 'node:vm';
import {and, eq, isNotNull, isNull} from 'drizzle-orm';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import {afterAll, beforeAll, beforeEach, describe, expect, it} from 'vitest';
import {APP_KIND, LICENCE_TYPE, REMOVED_PERSON_NAME, WORKSPACE_EXPORT_MEMORY_BUDGET_BYTES} from '@/lib/constants';
import {MIGRATIONS_FOLDER, type AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import * as schema from '@/lib/db/schema';
import {createApp, updateApp} from './apps';
import {approveSnapshot, generateSnapshot} from './cima-report-snapshots';
import {createRisk} from './cima-risks';
import {createLegalEntity} from './legal-entities';
import {removePersonalData} from './personal-data';
import {createPerson} from './people';
import {exportWorkspaceStream} from './workspace-export';

/**
 * ADV41 and [140] against real Postgres (PGlite runs one transaction at a time). Runs only with ADV41_PG_URL set to a throwaway
 * database. A third connection holds the leaver's row (FOR UPDATE) so the removal and an owner change queue on it in
 * a known order: the removal first. Fictional data only.
 */
const URL = process.env.ADV41_PG_URL;
const TODAY = '2026-11-29';
const ACTOR = {name: 'Morgan Admin', keyId: null};

describe.skipIf(!URL)('ADV41 real Postgres: removing personal data while someone assigns the person', () => {
  const clients: postgres.Sql[] = [];
  const connect = () => {
    const client = postgres(URL!, {max: 1, onnotice: () => {}});
    clients.push(client);
    return drizzle(client, {schema}) as unknown as AppDatabase;
  };
  let admin: postgres.Sql;
  let db: AppDatabase;
  let workspaceId: string;

  beforeAll(async () => {
    admin = postgres(URL!, {max: 2, onnotice: () => {}});
    db = connect();
    await migrate(db as never, {migrationsFolder: MIGRATIONS_FOLDER});
  });
  afterAll(async () => {
    await Promise.all([admin, ...clients].map((client) => client.end()));
  });
  beforeEach(async () => {
    workspaceId = newId();
    await db.insert(schema.workspaces).values({id: workspaceId, name: `ADV41 ${workspaceId}`, slug: `adv41-${workspaceId}`});
  });

  async function waitForLockWaiters(count: number) {
    for (let i = 0; i < 400; i++) {
      const [row] = await admin`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`;
      if (row.n >= count) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`never saw ${count} lock waiters`);
  }
  async function holdPersonRow(personId: string) {
    const holder = await admin.reserve();
    await holder`begin`;
    await holder`select id from people where id = ${personId} for update`;
    return async () => {
      await holder`commit`;
      holder.release();
    };
  }
  const settle = <T,>(promise: Promise<T>) => promise.then((value) => ({ok: true as const, value}), (error: Error) => ({ok: false as const, error: error.message}));

  it('ADV41-14 an owner change to the person being removed is never let through: no active application ends up owned by "Removed person"', async () => {
    const avery = await createPerson(db, workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    const blake = await createPerson(db, workspaceId, {name: 'Blake Leaver', email: 'blake@example.test'});
    const app = await createApp(db, workspaceId, {name: 'Northwind Portal', kind: APP_KIND.saas, ownerId: avery.id});

    const release = await holdPersonRow(blake.id);
    const removal = settle(removePersonalData(connect(), workspaceId, blake.id, ACTOR, TODAY));
    await waitForLockWaiters(1);
    const ownerChange = settle(updateApp(connect(), workspaceId, app.id, {ownerId: blake.id}, TODAY, ACTOR));
    await waitForLockWaiters(2);
    await release();
    const [removed, changed] = await Promise.all([removal, ownerChange]);

    const owned = await db
      .select({app: schema.apps.name, owner: schema.people.name})
      .from(schema.apps)
      .innerJoin(schema.people, eq(schema.people.id, schema.apps.ownerId))
      .where(and(eq(schema.apps.workspaceId, workspaceId), isNull(schema.apps.archivedAt), eq(schema.people.name, REMOVED_PERSON_NAME)));
    expect({removalOk: removed.ok, ownerChangeOk: changed.ok, activeAppsOwnedByRemovedPerson: owned}).toMatchObject({activeAppsOwnedByRemovedPerson: []});
  }, 60_000);

  it('[140] an approval and a removal at the same moment: the count the removal records includes every approved snapshot that keeps the name', async () => {
    const user = async (name: string) => {
      const id = newId();
      await db.insert(schema.users).values({id, name, email: `${name.split(' ')[0].toLowerCase()}.${id}@example.test`, passwordHash: 'not-a-password-hash'});
      return {name, keyId: null, userId: id};
    };
    const [casey, riley] = [await user('Casey Contributor'), await user('Riley Reviewer')];
    const caller = {userId: null, isTenantAdmin: true};
    const entity = await createLegalEntity(db, workspaceId, {legalName: 'Harbour Trust Ltd', licenceType: LICENCE_TYPE.corporateServices}, ACTOR, null);
    const dana = await createPerson(db, workspaceId, {name: 'Dana Leaver', email: 'dana@example.test'});
    await createRisk(db, workspaceId, entity.id, {title: 'Single hosting region', ownerId: dana.id}, casey, caller);
    const draft = await generateSnapshot(db, workspaceId, entity.id, '', casey, caller);

    // A third connection holds the draft's files, so the approval stops part-way, as a slow one would.
    const holder = await admin.reserve();
    await holder`begin`;
    await holder`select id from cima_report_snapshot_files where snapshot_id = ${draft.id} for update`;
    const approval = settle(approveSnapshot(connect(), workspaceId, entity.id, draft.id, riley, caller));
    await waitForLockWaiters(1);
    const removal = settle(removePersonalData(connect(), workspaceId, dana.id, ACTOR, TODAY));
    await waitForLockWaiters(2);
    await holder`commit`;
    holder.release();
    const [approved, removed] = await Promise.all([approval, removal]);

    const keptNow = await db
      .select({id: schema.cimaReportSnapshots.id})
      .from(schema.cimaReportSnapshots)
      .where(and(eq(schema.cimaReportSnapshots.workspaceId, workspaceId), isNotNull(schema.cimaReportSnapshots.approvedAt)));
    expect({approved: approved.ok, recorded: removed.ok ? removed.value.approvedReportSnapshots : removed.error, approvedSnapshotsKept: keptNow.length}).toEqual({
      approved: true,
      recorded: 1,
      approvedSnapshotsKept: 1,
    });
  }, 60_000);

  it('ADV41-8b [55] on real Postgres: memory the export retains (heap plus buffers, after collection) while streaming 60,000 audit events stays under the budget and under half the archive', async () => {
    const owner = await createPerson(db, workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    const app = await createApp(db, workspaceId, {name: 'Northwind Portal', kind: APP_KIND.saas, ownerId: owner.id});
    await admin.unsafe(`insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id, app_id, from_value, to_value, note)
      select gen_random_uuid(), '${workspaceId}', now(), 'System', 'app.score_changed', 'app', '${app.id}', '${app.id}', '80', '75', 'Dependencies: 2 known advisories (lodash, minimist); hosting: end of support in 60 days'
      from generate_series(1, 60000)`);
    // Collect before each sample so only what the export still holds counts, not garbage; Buffers live outside heapUsed.
    v8.setFlagsFromString('--expose_gc');
    const gc = vm.runInNewContext('gc') as () => void;
    const retained = () => {
      gc();
      const usage = process.memoryUsage();
      return usage.heapUsed + usage.arrayBuffers;
    };
    const baseline = retained();
    let peak = 0;
    let bytes = 0;
    let reads = 0;
    const sample = () => {
      peak = Math.max(peak, retained() - baseline);
    };
    const reader = exportWorkspaceStream(db, workspaceId, {name: 'Morgan Admin', keyId: null}).getReader();
    for (;;) {
      const {done, value} = await reader.read();
      if (done) {
        break;
      }
      bytes += value.byteLength;
      reads += 1;
      if (reads % 16 === 0) {
        sample();
      }
    }
    sample();
    console.info(
      `ADV41-8b streamed ${(bytes / 1e6).toFixed(1)} MB; retained peak (heap plus buffers, after gc) ${(peak / 1e6).toFixed(1)} MB (budget ${(WORKSPACE_EXPORT_MEMORY_BUDGET_BYTES / 1e6).toFixed(0)} MB, half the archive ${(bytes / 2e6).toFixed(1)} MB)`,
    );
    expect(bytes).toBeGreaterThan(0);
    expect(peak).toBeLessThan(WORKSPACE_EXPORT_MEMORY_BUDGET_BYTES);
    expect(peak).toBeLessThan(bytes / 2);
  }, 120_000);
});
