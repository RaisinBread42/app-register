import {randomBytes, randomUUID} from 'node:crypto';
import {and, eq} from 'drizzle-orm';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {PROPOSAL_KIND, PROPOSAL_STATUS, SOURCE_PROVIDER, SYNC_SOURCE} from '@/lib/constants';
import {MIGRATIONS_FOLDER, type AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import * as schema from '@/lib/db/schema';
import {connectAzure, syncAzure} from './azure-sync';
import {addCandidates, findApplications, getDiscovery} from './discovery';
import {connectEntra, syncEntra} from './entra-sync';
import {errorCode} from './errors';
import {createPerson} from './people';
import {addCredential} from './source-sync';
import {fakeAzure, FAKE_CLIENT, FAKE_SECRET, FAKE_TENANT, siteRow} from './test/fake-azure';
import {fakeCodeHosts} from './test/fake-code-hosts';
import {CLIENT_ID, CLIENT_SECRET, FIGMA, fakeEntra, SLACK, TENANT_APPS, TENANT_ID} from './test/fake-entra';

/**
 * [84] Adversarial, second round, against real Postgres (PGlite runs one transaction at a time). Runs only with
 * ADV41_PG_URL set to a throwaway database. A third connection holds one row for a moment (as any request that touches
 * it does), so that two real service calls reach their own locks in a known order; nothing in the services is changed or
 * mocked. Sources are fakes; every name, tenant and secret is fictional.
 */
const URL = process.env.ADV41_PG_URL;
const ACTOR = {name: 'Morgan Admin', keyId: null, userId: null};
const NOW = new Date('2026-12-05T09:00:00Z');
const LATER = new Date('2026-12-05T09:05:00Z');
const TOKEN = 'azdo_pat_fictional_0123456789abcdef';

describe.skipIf(!URL)('[84] adversarial 2: real Postgres, two requests at once', () => {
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
    await db.insert(schema.workspaces).values({id: workspaceId, name: `ADV84B ${workspaceId}`, slug: `adv84b-${workspaceId}`});
    ownerId = (await createPerson(db, workspaceId, {name: 'Priya Natarajan', email: 'priya@example.test'})).id;
  });
  afterEach(() => vi.unstubAllEnvs());

  /** Waits until `count` sessions of this database wait on a lock. */
  async function waitersReach(count: number) {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const [{n}] = await admin`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`;
      if (n >= count) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`never saw ${count} lock waiters`);
  }

  const outcome = (result: PromiseSettledResult<unknown>) => (result.status === 'fulfilled' ? 'ok' : (errorCode(result.reason) ?? (result.reason as Error).name));
  /** Two ids in a known order, so a lock taken "by id" takes them in that order. */
  const orderedIds = () => [randomUUID(), randomUUID()].sort();

  it('ADV84B-02 "Add 2 applications" of two Azure candidates while "Find my applications" runs: the find waits for the add, then sees its decision (no deadlock, no 500)', async () => {
    await connectAzure(db, workspaceId, {tenantId: FAKE_TENANT, clientId: FAKE_CLIENT, clientSecret: FAKE_SECRET}, ACTOR);
    await findApplications(db, workspaceId, fakeAzure({resources: [siteRow('aaa-ledger'), siteRow('zzz-telemetry')]}).send, NOW);
    // Azure's first read stored the resources with ids in no particular order; here zzz-telemetry's sorts first.
    const [first, second] = orderedIds();
    await db.update(schema.azureResources).set({id: first}).where(and(eq(schema.azureResources.workspaceId, workspaceId), eq(schema.azureResources.name, 'zzz-telemetry')));
    await db.update(schema.azureResources).set({id: second}).where(and(eq(schema.azureResources.workspaceId, workspaceId), eq(schema.azureResources.name, 'aaa-ledger')));
    // The review sends the ticked rows in its order: by name.
    const items = (await getDiscovery(db, workspaceId)).candidates.map((row) => ({id: row.id, ownerId}));
    expect(items).toHaveLength(2);

    // Another request holds aaa-ledger's row for a moment (the daily read of Azure updates every resource row).
    const holder = await admin.reserve();
    await holder`begin`;
    await holder`select id from azure_resources where id = ${second} for share`;
    // Admin A's "Add 2 applications" adds aaa-ledger's app and waits to link its resource...
    const bulk = addCandidates(connect(), workspaceId, {items}, ACTOR);
    await waitersReach(1);
    // ...while Admin B's "Find my applications" reads Azure (a new resource this time) and asks about the unlinked ones.
    const find = findApplications(connect(), workspaceId, fakeAzure({resources: [siteRow('mmm-harbour-portal')]}).send, LATER);
    await waitersReach(2);
    await holder`commit`;
    holder.release();

    const [added, found] = await Promise.allSettled([bulk, find]);
    const azure = found.status === 'fulfilled' ? found.value.find((row) => row.source === SYNC_SOURCE.azure) : undefined;
    // discovery.ts proposeAzureCandidates: "The row lock that accepting a resource's proposal also takes: a find during an
    // add waits, then sees its decision."
    expect({add: outcome(added), find: outcome(found), azureRead: azure?.isOk}).toEqual({add: 'ok', find: 'ok', azureRead: true});
  }, 60_000);

  it('ADV84B-05 "Add 2 applications" of two Azure candidates while the daily job reads Azure: no deadlock, and the read does not fail', async () => {
    await connectAzure(db, workspaceId, {tenantId: FAKE_TENANT, clientId: FAKE_CLIENT, clientSecret: FAKE_SECRET}, ACTOR);
    await findApplications(db, workspaceId, fakeAzure({resources: [siteRow('aaa-ledger'), siteRow('zzz-telemetry')]}).send, NOW);
    const items = (await getDiscovery(db, workspaceId)).candidates.map((row) => ({id: row.id, ownerId}));
    const [aaa] = await db.select({id: schema.azureResources.id}).from(schema.azureResources).where(and(eq(schema.azureResources.workspaceId, workspaceId), eq(schema.azureResources.name, 'aaa-ledger')));

    const holder = await admin.reserve();
    await holder`begin`;
    await holder`select id from azure_resources where id = ${aaa.id} for share`;
    // The add links aaa-ledger first (the review's order, by name)...
    const bulk = addCandidates(connect(), workspaceId, {items}, ACTOR);
    await waitersReach(1);
    // ...while the daily read stores the resources in the order Resource Graph answers them.
    const daily = syncAzure(connect(), workspaceId, fakeAzure({resources: [siteRow('zzz-telemetry'), siteRow('aaa-ledger')]}).send, LATER);
    await waitersReach(2);
    await holder`commit`;
    holder.release();

    const [added, read] = await Promise.allSettled([bulk, daily]);
    expect({add: outcome(added), dailyRead: read.status === 'fulfilled' ? read.value?.isOk : outcome(read), error: read.status === 'fulfilled' ? read.value?.error : null}).toEqual({add: 'ok', dailyRead: true, error: null});
  }, 60_000);

  it('ADV84B-04 "Add 2 applications" of two found repositories while "Find my applications" reads their Azure DevOps project again: the find waits for the add, then sees its decision (no deadlock, no 500)', async () => {
    await addCredential(db, workspaceId, {provider: SOURCE_PROVIDER.azureDevOps, label: 'Contoso Portal', token: TOKEN, organization: 'contoso', project: 'Portal'}, ACTOR);
    // Azure DevOps lists a project's repositories in its own order, not by name.
    const project = fakeCodeHosts([
      {name: 'zeta-api', author: 'priya@example.test'},
      {name: 'alpha-web', author: 'priya@example.test'},
    ]);
    await findApplications(db, workspaceId, project.send, NOW);
    // The review sends the ticked rows in its order: by name.
    const items = (await getDiscovery(db, workspaceId)).candidates.map((row) => ({id: row.id}));
    expect(items).toHaveLength(2);

    // Another request holds alpha-web's found row for a moment.
    const holder = await admin.reserve();
    await holder`begin`;
    await holder`select id from discovered_repositories where workspace_id = ${workspaceId} and name = 'alpha-web' for share`;
    // Admin A's "Add 2 applications" waits on alpha-web's found row (the lock 12828e7 added to the accept)...
    const bulk = addCandidates(connect(), workspaceId, {items}, ACTOR);
    await waitersReach(1);
    // ...while Admin B's "Find my applications" writes the project's repositories in the order Azure DevOps lists them.
    const find = findApplications(connect(), workspaceId, project.send, LATER);
    await waitersReach(2);
    await holder`commit`;
    holder.release();

    const [added, found] = await Promise.allSettled([bulk, find]);
    const read = found.status === 'fulfilled' ? found.value[0] : undefined;
    // discovery.ts writeFound: "under the row lock an add of it also takes: a find during an add waits for it, then sees its decision".
    expect({add: outcome(added), findRead: read?.isOk ?? outcome(found), error: read?.error ?? null}).toEqual({add: 'ok', findRead: true, error: null});
  }, 60_000);

  it('ADV84B-03 "Add 2 applications" of two Entra ID SaaS candidates, an accept of one in New this week, and the Entra ID read at once: no deadlock (no 500, no failed read)', async () => {
    await connectEntra(db, workspaceId, {tenantId: TENANT_ID, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET}, ACTOR);
    // Two SaaS candidates, as an earlier read proposed them: Figma's id sorts after Slack's, and Figma's row came first.
    const [slack, figma] = orderedIds();
    for (const [id, subjectKey, subjectName] of [
      [figma, FIGMA, 'Figma'],
      [slack, SLACK, 'Slack'],
    ]) {
      await db.insert(schema.proposals).values({id, workspaceId, appId: null, source: SYNC_SOURCE.entraId, kind: PROPOSAL_KIND.saasApp, subjectKey, subjectName, evidence: `enterprise application ${subjectKey}`, proposedAt: NOW});
    }

    // Admin A accepts Slack in New this week: the accept holds its proposal while it adds the app.
    const holder = await admin.reserve();
    await holder`begin`;
    await holder`select id from proposals where id = ${slack} for share`;
    // Admin B ticks both in the review and adds them: the add locks its candidates and waits for Slack's...
    const bulk = addCandidates(connect(), workspaceId, {items: [{id: slack, ownerId}, {id: figma, ownerId}]}, ACTOR);
    await waitersReach(1);
    // ...while the daily job (or a find) reads Entra ID, which locks every open SaaS proposal.
    const read = syncEntra(connect(), workspaceId, fakeEntra(TENANT_APPS, []).send, LATER);
    await waitersReach(2);
    await holder`commit`;
    holder.release();

    const [added, entra] = await Promise.allSettled([bulk, read]);
    const statuses = await db.select({status: schema.proposals.status}).from(schema.proposals).where(eq(schema.proposals.workspaceId, workspaceId));
    // entra-sync.ts writeRead: "Lock in the order a person's accept does … so an accept that commits meanwhile is waited for".
    expect({add: outcome(added), entraRead: entra.status === 'fulfilled' ? (entra.value?.isOk ?? null) : outcome(entra), accepted: statuses.filter((row) => row.status === PROPOSAL_STATUS.accepted).length}).toEqual({
      add: 'ok',
      entraRead: true,
      accepted: 2,
    });
  }, 60_000);
});
