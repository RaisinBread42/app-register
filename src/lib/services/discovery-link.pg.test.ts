import {randomBytes} from 'node:crypto';
import {eq} from 'drizzle-orm';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND} from '@/lib/constants';
import {MIGRATIONS_FOLDER, type AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import * as schema from '@/lib/db/schema';
import {createApp} from './apps';
import {connectAzure} from './azure-sync';
import {findApplications, getDiscovery, linkCandidate} from './discovery';
import {ConflictError} from './errors';
import {createPerson} from './people';
import {fakeAzure, FAKE_CLIENT, FAKE_SECRET, FAKE_TENANT, siteRow} from './test/fake-azure';

/**
 * [84] "Link to ‹App›" against real Postgres: a rename of the app that commits while the Link waits is seen, so the row
 * is never linked to an app no longer of its name. Runs only with ADV41_PG_URL set to a throwaway database. Fictional
 * names, tenants and secrets only.
 */
const URL = process.env.ADV41_PG_URL;
const ACTOR = {name: 'Morgan Admin', keyId: null, userId: null};
const NOW = new Date('2026-12-05T09:00:00Z');

describe.skipIf(!URL)('[84] Link to an application: real Postgres', () => {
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
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    workspaceId = newId();
    await db.insert(schema.workspaces).values({id: workspaceId, name: `Link ${workspaceId}`, slug: `link-${workspaceId}`});
  });
  afterEach(() => vi.unstubAllEnvs());

  /** Waits until a session of this database waits on a lock. */
  async function aWaiter() {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const [{n}] = await admin`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`;
      if (n > 0) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error('never saw a lock waiter');
  }

  it('a rename that commits while Link to the app waits: the name is checked again, nothing is linked, the row stays', async () => {
    const ownerId = (await createPerson(db, workspaceId, {name: 'Priya Natarajan', email: 'priya@example.test'})).id;
    await connectAzure(db, workspaceId, {tenantId: FAKE_TENANT, clientId: FAKE_CLIENT, clientSecret: FAKE_SECRET}, ACTOR);
    await findApplications(db, workspaceId, fakeAzure({resources: [siteRow('app-fleet-telemetry-prod', {group: 'rg-fleet'})]}).send, NOW);
    const fleet = await createApp(db, workspaceId, {name: 'Fleet Telemetry', kind: APP_KIND.inHouse, ownerId});
    const [row] = (await getDiscovery(db, workspaceId)).candidates;

    // A rename holds the app's row, as an edit does, until it commits.
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let renamed!: () => void;
    const isRenamed = new Promise<void>((resolve) => (renamed = resolve));
    const renaming = admin.begin(async (sql) => {
      await sql`update apps set name = 'Crew Rota Legacy' where id = ${fleet.id}`;
      renamed();
      await held;
    });
    await isRenamed;
    const link = linkCandidate(connect(), workspaceId, row.id, {appId: fleet.id}, ACTOR);
    await aWaiter();
    release();
    await renaming;

    const [result] = await Promise.allSettled([link]);
    const [resource] = await db.select({appId: schema.azureResources.appId}).from(schema.azureResources).where(eq(schema.azureResources.workspaceId, workspaceId));
    expect({isRefused: result.status === 'rejected' && result.reason instanceof ConflictError, linkedTo: resource.appId, stillInReview: (await getDiscovery(db, workspaceId)).candidates.length}).toEqual({
      isRefused: true,
      linkedTo: null,
      stillInReview: 1,
    });
  });
});
