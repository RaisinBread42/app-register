import {randomBytes} from 'node:crypto';
import {and, eq} from 'drizzle-orm';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND} from '@/lib/constants';
import {MIGRATIONS_FOLDER, type AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import * as schema from '@/lib/db/schema';
import {archiveApp, createApp} from './apps';
import {connectAzure, syncAzure} from './azure-sync';
import {findApplications, getDiscovery, linkCandidate} from './discovery';
import {connectEntra, syncEntra} from './entra-sync';
import {errorCode} from './errors';
import {createPerson} from './people';
import {fakeAzure, FAKE_CLIENT, FAKE_SECRET, FAKE_TENANT, siteRow} from './test/fake-azure';
import {CLIENT_ID, CLIENT_SECRET, fakeEntra, servicePrincipal, TENANT_ID} from './test/fake-entra';

/**
 * [84] Adversarial, sixth round, against real Postgres: "Link to ‹App›" takes the application's row after the candidate's
 * rows (LOCK ORDER step 4). Runs only with ADV41_PG_URL set to a throwaway database. A third connection holds a row for a
 * moment (as an edit of the app does), so real service calls reach their locks in a known order; nothing is mocked.
 * Sources are fakes; every name, tenant and secret is fictional.
 */
const URL = process.env.ADV41_PG_URL;
const ACTOR = {name: 'Morgan Admin', keyId: null, userId: null};
const NOW = new Date('2026-12-05T09:00:00Z');
const LATER = new Date('2026-12-06T02:00:00Z');
const FLEET = [siteRow('app-fleet-telemetry-prod', {group: 'rg-fleet'}), siteRow('app-fleet-telemetry-staging', {group: 'rg-fleet'})];
const FLEET_SAAS = 'aaaaaaaa-0000-4000-8000-0000000000f1';
const DEADLOCK = '40P01';

describe.skipIf(!URL)('[84] adversarial 6: real Postgres, Link to ‹App›', () => {
  const clients: postgres.Sql[] = [];
  const connect = () => {
    const client = postgres(URL!, {max: 1, onnotice: () => {}});
    clients.push(client);
    return drizzle(client, {schema}) as unknown as AppDatabase;
  };
  let admin: postgres.Sql;
  let db: AppDatabase;
  let workspaceId: string;
  let ownerId: string;

  beforeAll(async () => {
    admin = postgres(URL!, {max: 4, onnotice: () => {}});
    db = connect();
    await migrate(db as never, {migrationsFolder: MIGRATIONS_FOLDER});
  });
  afterAll(async () => {
    await Promise.all([admin, ...clients].map((client) => client.end()));
  });
  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    workspaceId = newId();
    await db.insert(schema.workspaces).values({id: workspaceId, name: `ADV84F ${workspaceId}`, slug: `adv84f-${workspaceId}`});
    ownerId = (await createPerson(db, workspaceId, {name: 'Priya Natarajan', email: 'priya@example.test'})).id;
  });
  afterEach(() => vi.unstubAllEnvs());

  /** Waits until `count` sessions of this database wait on a lock (or `done` settles first). */
  async function waitersReach(count: number, done?: Promise<unknown>) {
    let isDone = false;
    void done?.then(
      () => (isDone = true),
      () => (isDone = true),
    );
    for (let attempt = 0; attempt < 200 && !isDone; attempt += 1) {
      const [{n}] = await admin`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`;
      if (n >= count) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    if (!isDone) {
      throw new Error(`never saw ${count} lock waiters`);
    }
  }

  /** What a call ended with: ok, a source read's stored error, or the error's database code or name. */
  const outcome = (result: PromiseSettledResult<unknown>) => {
    if (result.status === 'rejected') {
      return errorCode(result.reason) ?? (result.reason as Error).name;
    }
    const value = result.value as {isOk?: boolean; error?: string | null} | null;
    return value && value.isOk === false ? (value.error ?? 'failed') : 'ok';
  };

  /** The "fleet-telemetry" Azure group waiting in the review, found before "Fleet Telemetry" was added by hand. */
  async function fleetGroup() {
    await connectAzure(db, workspaceId, {tenantId: FAKE_TENANT, clientId: FAKE_CLIENT, clientSecret: FAKE_SECRET}, ACTOR);
    await findApplications(db, workspaceId, fakeAzure({resources: FLEET}).send, NOW);
    const fleet = await createApp(db, workspaceId, {name: 'Fleet Telemetry', kind: APP_KIND.inHouse, ownerId});
    const group = (await getDiscovery(db, workspaceId)).candidates.find((row) => row.name === 'fleet-telemetry')!;
    expect(group.registerApp?.id).toBe(fleet.id);
    return {fleet, group};
  }

  const linkedTo = async () =>
    (await db.select({appId: schema.azureResources.appId}).from(schema.azureResources).where(eq(schema.azureResources.workspaceId, workspaceId))).map((row) => row.appId);

  it('ADV84F-03 Link to ‹App› waiting for an edit of that app, while the nightly Azure read, an archive of the app and an Entra ID read that links to it all run: no deadlock', async () => {
    const {fleet, group} = await fleetGroup();
    await connectEntra(db, workspaceId, {tenantId: TENANT_ID, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET}, ACTOR);

    // An Admin edits Fleet Telemetry: updateApp holds its row FOR UPDATE for the edit.
    const holder = await admin.reserve();
    await holder`begin`;
    await holder`select id from apps where id = ${fleet.id} for update`;
    // Link to Fleet Telemetry: the candidates and resources, then waits for the app's row (step 4)...
    const link = linkCandidate(connect(), workspaceId, group.id, {appId: fleet.id}, ACTOR);
    await waitersReach(1);
    // ...the nightly Azure read waits for the candidates the Link holds...
    const read = syncAzure(connect(), workspaceId, fakeAzure({resources: FLEET}).send, LATER);
    await waitersReach(2);
    // ...another Admin archives the app, and Entra ID's read links its "Fleet Telemetry" enterprise app to it.
    const archive = archiveApp(connect(), workspaceId, fleet.id, ACTOR);
    await waitersReach(3);
    const entra = syncEntra(connect(), workspaceId, fakeEntra([servicePrincipal(FLEET_SAAS, 'Fleet Telemetry')], []).send, LATER);
    await waitersReach(4);
    await holder`commit`;
    holder.release();

    const results = await Promise.allSettled([link, read, archive, entra]);
    const said = results.map(outcome);
    expect(`link: ${said[0]}; read: ${said[1]}; archive: ${said[2]}; entra: ${said[3]}`).not.toContain(DEADLOCK);
    expect(said).toEqual(['ok', 'ok', 'ok', 'ok']);
  }, 60_000);

  it('ADV84F-04 two Admins Link one Azure group at once, to two apps of its name: one links every resource, the other is refused', async () => {
    const {fleet, group} = await fleetGroup();
    const second = await createApp(db, workspaceId, {name: 'fleet-telemetry', kind: APP_KIND.inHouse, ownerId});
    const [candidate] = await db.select({id: schema.proposals.id}).from(schema.proposals).where(and(eq(schema.proposals.workspaceId, workspaceId), eq(schema.proposals.subjectName, 'app-fleet-telemetry-prod')));

    // Another request holds one candidate's row for a moment, so both Links queue behind it.
    const holder = await admin.reserve();
    await holder`begin`;
    await holder`select id from proposals where id = ${candidate.id} for share`;
    const first = linkCandidate(connect(), workspaceId, group.id, {appId: fleet.id}, ACTOR);
    await waitersReach(1);
    const other = linkCandidate(connect(), workspaceId, group.id, {appId: second.id}, ACTOR);
    await waitersReach(2);
    await holder`commit`;
    holder.release();

    const said = (await Promise.allSettled([first, other])).map(outcome);
    const apps = [...new Set(await linkedTo())];
    expect({said: [...said].sort(), oneApp: apps.length === 1 && apps[0] !== null}).toEqual({said: ['ValidationError', 'ok'], oneApp: true});
  }, 60_000);
});
