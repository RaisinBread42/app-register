import {randomBytes} from 'node:crypto';
import {and, eq} from 'drizzle-orm';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, PROPOSAL_KIND, PROPOSAL_STATUS} from '@/lib/constants';
import {MIGRATIONS_FOLDER, type AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import * as schema from '@/lib/db/schema';
import {archiveApp, createApp} from './apps';
import {connectAzure, linkAzureResource, syncAzure} from './azure-sync';
import {findApplications, getDiscovery} from './discovery';
import {errorCode} from './errors';
import {createPerson} from './people';
import {fakeAzure, FAKE_CLIENT, FAKE_SECRET, FAKE_TENANT, siteRow} from './test/fake-azure';

/**
 * [84] Adversarial, fourth round, against real Postgres: [86]'s read now closes an open Azure candidate whose name
 * matches one active app. Runs only with ADV41_PG_URL set to a throwaway database. A third connection holds one row for
 * a moment (as any request that touches it does), so that real service calls reach their own locks in a known order;
 * nothing in the services is changed or mocked. Sources are fakes; every name, tenant and secret is fictional.
 */
const URL = process.env.ADV41_PG_URL;
const ACTOR = {name: 'Morgan Admin', keyId: null, userId: null};
const NOW = new Date('2026-12-05T09:00:00Z');
const LATER = new Date('2026-12-06T02:00:00Z');
const FLEET = [siteRow('app-fleet-telemetry-prod', {group: 'rg-fleet'}), siteRow('app-fleet-telemetry-staging', {group: 'rg-fleet'})];
const DEADLOCK = '40P01';

describe.skipIf(!URL)('[84] adversarial 4: real Postgres, [86] closing a candidate', () => {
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
    await db.insert(schema.workspaces).values({id: workspaceId, name: `ADV84D ${workspaceId}`, slug: `adv84d-${workspaceId}`});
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

  const outcome = (result: PromiseSettledResult<unknown>) => (result.status === 'fulfilled' ? 'ok' : (errorCode(result.reason) ?? (result.reason as Error).name));

  /** The "fleet-telemetry" Azure group (two resources) waiting in the review as one new application. */
  async function fleetCandidates() {
    await connectAzure(db, workspaceId, {tenantId: FAKE_TENANT, clientId: FAKE_CLIENT, clientSecret: FAKE_SECRET}, ACTOR);
    await findApplications(db, workspaceId, fakeAzure({resources: FLEET}).send, NOW);
    const rows = await db.select().from(schema.proposals).where(and(eq(schema.proposals.workspaceId, workspaceId), eq(schema.proposals.kind, PROPOSAL_KIND.azureApp)));
    expect(rows).toHaveLength(2);
    return rows;
  }

  const proposalsOf = () =>
    db.select({kind: schema.proposals.kind, status: schema.proposals.status, appId: schema.proposals.appId, subjectName: schema.proposals.subjectName}).from(schema.proposals).where(eq(schema.proposals.workspaceId, workspaceId));

  /** Another request holds one candidate's row for a moment (an Admin deciding it, say): the nightly read waits for it. */
  async function holdRow(proposalId: string) {
    const holder = await admin.reserve();
    await holder`begin`;
    await holder`select id from proposals where id = ${proposalId} for share`;
    return async () => {
      await holder`commit`;
      holder.release();
    };
  }

  it('ADV84D-02 an app archived while the nightly Azure read waits for a candidate\'s lock: the read does not close the candidate toward the archived app', async () => {
    const [candidate] = await fleetCandidates();
    const fleet = await createApp(db, workspaceId, {name: 'Fleet Telemetry', kind: APP_KIND.inHouse, ownerId});

    const release = await holdRow(candidate.id);
    // The nightly read: it has read the active apps already, then waits for the candidate's row...
    const read = syncAzure(connect(), workspaceId, fakeAzure({resources: FLEET}).send, LATER);
    await waitersReach(1, read);
    // ...while an Admin archives Fleet Telemetry (it takes no lock the read waits for).
    await archiveApp(connect(), workspaceId, fleet.id, ACTOR);
    await release();
    const result = await read;

    const rows = await proposalsOf();
    // A read that starts after the archive closes nothing (matchTargets keeps active apps only); this one must not either.
    expect({
      isOk: result?.isOk,
      openCandidates: rows.filter((row) => row.kind === PROPOSAL_KIND.azureApp && row.status === PROPOSAL_STATUS.open).length,
      proposalsToArchivedApp: rows.filter((row) => row.appId === fleet.id).length,
      inReview: (await getDiscovery(db, workspaceId)).candidates.length,
    }).toEqual({isOk: true, openCandidates: 2, proposalsToArchivedApp: 0, inReview: 1});
  }, 60_000);

  it('ADV84D-03 a second app with the same name key added while the nightly Azure read waits: the read guesses between apps no more than a read after it would', async () => {
    const [candidate] = await fleetCandidates();
    const fleet = await createApp(db, workspaceId, {name: 'Fleet Telemetry', kind: APP_KIND.inHouse, ownerId});

    const release = await holdRow(candidate.id);
    const read = syncAzure(connect(), workspaceId, fakeAzure({resources: FLEET}).send, LATER);
    await waitersReach(1, read);
    // Another Admin adds "fleet-telemetry" by hand meanwhile (allowed: app names are unique only ignoring case).
    const second = await createApp(connect(), workspaceId, {name: 'fleet-telemetry', kind: APP_KIND.inHouse, ownerId});
    await release();
    await read;

    const rows = await proposalsOf();
    // [86] matchTargets.byName: "One app for a key, or none when no app or several apps have it (a guess between apps is no match)."
    expect({
      openCandidates: rows.filter((row) => row.kind === PROPOSAL_KIND.azureApp && row.status === PROPOSAL_STATUS.open).length,
      proposalsToEitherApp: rows.filter((row) => row.appId === fleet.id || row.appId === second.id).length,
    }).toEqual({openCandidates: 2, proposalsToEitherApp: 0});
  }, 60_000);

  it('ADV84D-05 the nightly read closing a candidate while an Admin links one of its resources with "Link to…": no deadlock, and no open proposal left on the linked resource', async () => {
    await fleetCandidates();
    await createApp(db, workspaceId, {name: 'Fleet Telemetry', kind: APP_KIND.inHouse, ownerId});
    const quay = await createApp(db, workspaceId, {name: 'Quay Tracker', kind: APP_KIND.inHouse, ownerId});
    const [staging] = await db.select().from(schema.azureResources).where(and(eq(schema.azureResources.workspaceId, workspaceId), eq(schema.azureResources.name, 'app-fleet-telemetry-staging')));

    // Another request holds the staging resource's row: the read takes every open Azure proposal, then waits for it...
    const holder = await admin.reserve();
    await holder`begin`;
    await holder`select id from azure_resources where id = ${staging.id} for share`;
    const read = syncAzure(connect(), workspaceId, fakeAzure({resources: FLEET}).send, LATER);
    await waitersReach(1, read);
    // ...and the Admin's Link to… waits for the staging candidate the read holds.
    const link = linkAzureResource(connect(), workspaceId, staging.id, {appId: quay.id}, ACTOR);
    await waitersReach(2, link);
    await holder`commit`;
    holder.release();

    const [readResult, linkResult] = await Promise.allSettled([read, link]);
    const [linked] = await db.select({appId: schema.azureResources.appId}).from(schema.azureResources).where(eq(schema.azureResources.id, staging.id));
    const openOnStaging = (await proposalsOf()).filter((row) => row.subjectName === 'app-fleet-telemetry-staging' && row.status === PROPOSAL_STATUS.open);
    expect(`read: ${readResult.status === 'fulfilled' ? (readResult.value?.error ?? 'ok') : outcome(readResult)}; link: ${outcome(linkResult)}`).not.toContain(DEADLOCK);
    expect({link: outcome(linkResult), stagingLinkedTo: linked.appId, openOnStaging: openOnStaging.length}).toEqual({link: 'ok', stagingLinkedTo: quay.id, openOnStaging: 0});
  }, 60_000);
});
