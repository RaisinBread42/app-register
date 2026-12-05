import {randomBytes, randomUUID} from 'node:crypto';
import {and, eq} from 'drizzle-orm';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, PROPOSAL_DECISION, PROPOSAL_KIND, SOURCE_PROVIDER, SYNC_SOURCE} from '@/lib/constants';
import {MIGRATIONS_FOLDER, type AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import * as schema from '@/lib/db/schema';
import {createApp} from './apps';
import {connectAzure, linkAzureResource, syncAzure} from './azure-sync';
import {decideProposal} from './change-log';
import {addCandidates, findApplications, getDiscovery} from './discovery';
import {connectEntra, disconnectEntra} from './entra-sync';
import {errorCode} from './errors';
import {createPerson} from './people';
import {addCredential} from './source-sync';
import {fakeAzure, FAKE_CLIENT, FAKE_SECRET, FAKE_TENANT, siteRow} from './test/fake-azure';
import {fakeCodeHosts} from './test/fake-code-hosts';
import {CLIENT_ID, CLIENT_SECRET, FIGMA, TENANT_ID} from './test/fake-entra';

/**
 * [84] Adversarial, third round, against real Postgres (PGlite runs one transaction at a time): the one lock order of
 * round 2 (the comment above `lockCandidates` in change-log.ts) and the name checks under concurrency. Runs only with
 * ADV41_PG_URL set to a throwaway database. A third connection holds one row for a moment (as any request that touches
 * it does), so that real service calls reach their own locks in a known order; nothing in the services is changed or
 * mocked. Sources are fakes; every name, tenant and secret is fictional.
 */
const URL = process.env.ADV41_PG_URL;
const ACTOR = {name: 'Morgan Admin', keyId: null, userId: null};
const NOW = new Date('2026-12-05T09:00:00Z');
const LATER = new Date('2026-12-05T09:05:00Z');
const TOKEN = 'azdo_pat_fictional_0123456789abcdef';
const OTHER_TENANT = '22222222-3333-4444-8555-666666666666';

describe.skipIf(!URL)('[84] adversarial 3: real Postgres, the one lock order', () => {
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
    await db.insert(schema.workspaces).values({id: workspaceId, name: `ADV84C ${workspaceId}`, slug: `adv84c-${workspaceId}`});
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
  /** Two ids in a known order, so a lock taken "by id" takes them in that order. */
  const orderedIds = () => [randomUUID(), randomUUID()].sort();
  const DEADLOCK = '40P01';

  /** Two resources of one Azure group, found by "Find my applications"; the prod one's row id sorts first. */
  async function fleetGroup() {
    await connectAzure(db, workspaceId, {tenantId: FAKE_TENANT, clientId: FAKE_CLIENT, clientSecret: FAKE_SECRET}, ACTOR);
    await findApplications(db, workspaceId, fakeAzure({resources: [siteRow('app-fleet-telemetry-prod', {group: 'rg-fleet'}), siteRow('app-fleet-telemetry-staging', {group: 'rg-fleet'})]}).send, NOW);
    const [low, high] = orderedIds();
    const byName = (name: string) => and(eq(schema.azureResources.workspaceId, workspaceId), eq(schema.azureResources.name, name));
    await db.update(schema.azureResources).set({id: low}).where(byName('app-fleet-telemetry-prod'));
    await db.update(schema.azureResources).set({id: high}).where(byName('app-fleet-telemetry-staging'));
    const [prod] = await db.select({id: schema.proposals.id}).from(schema.proposals).where(and(eq(schema.proposals.workspaceId, workspaceId), eq(schema.proposals.subjectName, 'app-fleet-telemetry-prod')));
    return {prodResource: low, stagingResource: high, prodProposal: prod.id};
  }

  it('ADV84C-04 accepting an Azure group while an Admin links another resource of that group with "Link to…": they wait for each other, never deadlock', async () => {
    const {prodResource, stagingResource, prodProposal} = await fleetGroup();
    const quay = await createApp(db, workspaceId, {name: 'Quay Tracker', kind: APP_KIND.inHouse, ownerId});

    // Another request holds the prod resource's row for a moment (the daily read of Azure updates every resource row).
    const holder = await admin.reserve();
    await holder`begin`;
    await holder`select id from azure_resources where id = ${prodResource} for share`;
    // Admin A accepts the "fleet-telemetry" candidate (its prod row): round 2 locks the whole group's proposals, then
    // waits for the prod resource's row...
    const accept = decideProposal(connect(), workspaceId, prodProposal, PROPOSAL_DECISION.accept, ACTOR, {ownerId});
    await waitersReach(1);
    // ...while Admin B links the staging resource to Quay Tracker on the Azure card (Link to…).
    const link = linkAzureResource(connect(), workspaceId, stagingResource, {appId: quay.id}, ACTOR);
    await waitersReach(2, link);
    await holder`commit`;
    holder.release();

    const [accepted, linked] = await Promise.allSettled([accept, link]);
    // change-log.ts LOCK ORDER: "Every request that decides proposals … takes its row locks in this one order, so two of
    // them wait for each other and never deadlock". Linking closes the resource's open proposals (it decides them).
    expect(`accept: ${outcome(accepted)}; link: ${outcome(linked)}`).not.toContain(DEADLOCK);
  }, 60_000);

  it('ADV84C-05 two "Add" requests at once, each with a repository named "portal" from another Azure DevOps project: the later one is refused as named like an active application, never joined to it unlinked', async () => {
    for (const project of ['Alpha', 'Beta']) {
      await addCredential(db, workspaceId, {provider: SOURCE_PROVIDER.azureDevOps, label: `Contoso ${project}`, token: TOKEN, organization: 'contoso', project}, ACTOR);
    }
    await findApplications(db, workspaceId, fakeCodeHosts([{name: 'portal', author: 'priya@example.test', dependencies: {express: '^5.0.0'}}]).send, NOW);
    const {candidates} = await getDiscovery(db, workspaceId);
    const alpha = candidates.find((row) => row.location === 'contoso / Alpha')!;
    const beta = candidates.find((row) => row.location === 'contoso / Beta')!;

    // Another request holds the workspace row for a moment (any app added by hand takes it for the plan check).
    const holder = await admin.reserve();
    await holder`begin`;
    await holder`select id from workspaces where id = ${workspaceId} for share`;
    // Admin A adds Alpha's "portal" and Admin B adds Beta's "portal", in two tabs or two browsers.
    const first = addCandidates(connect(), workspaceId, {items: [{id: alpha.id, ownerId}]}, ACTOR);
    await waitersReach(1);
    const second = addCandidates(connect(), workspaceId, {items: [{id: beta.id, ownerId}]}, ACTOR);
    await waitersReach(2);
    await holder`commit`;
    holder.release();

    const results = await Promise.allSettled([first, second]);
    const portalApps = await db.select({id: schema.apps.id}).from(schema.apps).where(and(eq(schema.apps.workspaceId, workspaceId), eq(schema.apps.name, 'portal')));
    const links = await db.select({project: schema.appRepositories.project}).from(schema.appRepositories).where(eq(schema.appRepositories.workspaceId, workspaceId));
    // Round 2's decision (ADV84B-01): "A ticked row named like an active application is refused (400, all or nothing)";
    // the other repository waits in the review, to be added under another name.
    expect({
      outcomes: results.map(outcome).sort(),
      apps: portalApps.length,
      links: links.length,
      stillInReview: (await getDiscovery(db, workspaceId)).candidates.length,
    }).toEqual({outcomes: ['ValidationError', 'ok'], apps: 1, links: 1, stillInReview: 1});
  }, 60_000);

  it('ADV84C-06 "Add 2 applications" while "Find my applications" reads the same Azure DevOps project, with repository names outside plain ASCII: the find waits for the add (no deadlock)', async () => {
    await addCredential(db, workspaceId, {provider: SOURCE_PROVIDER.azureDevOps, label: 'Contoso Portal', token: TOKEN, organization: 'contoso', project: 'Portal'}, ACTOR);
    // Azure DevOps allows any letters: a rare kanji (outside the Basic Multilingual Plane) and full-width brackets.
    const project = fakeCodeHosts([
      {name: '𠮷野家-pos', author: 'priya@example.test'},
      {name: '（新）portal', author: 'priya@example.test'},
    ]);
    await findApplications(db, workspaceId, project.send, NOW);
    const items = (await getDiscovery(db, workspaceId)).candidates.map((row) => ({id: row.id}));
    expect(items).toHaveLength(2);

    // Another request holds "（新）portal"'s found row for a moment: the one the add locks first (by subject key, collate "C").
    const holder = await admin.reserve();
    await holder`begin`;
    await holder`select id from discovered_repositories where workspace_id = ${workspaceId} and name = '（新）portal' for share`;
    const bulk = addCandidates(connect(), workspaceId, {items}, ACTOR);
    await waitersReach(1);
    // The find writes the found rows "in subject-key order, the order an add locks them in" (writeFound's comment).
    const find = findApplications(connect(), workspaceId, project.send, LATER);
    await waitersReach(2);
    await holder`commit`;
    holder.release();

    const [added, found] = await Promise.allSettled([bulk, find]);
    const read = found.status === 'fulfilled' ? found.value[0] : undefined;
    expect({add: outcome(added), findRead: read?.isOk ?? outcome(found), error: read?.error ?? null}).toEqual({add: 'ok', findRead: true, error: null});
  }, 60_000);

  it('ADV84C-07 "Add" of an Azure group, the daily Azure read and an Admin replacing the Azure secret at once: no deadlock', async () => {
    await fleetGroup();
    // Round 2: one row for the group (round 1 listed one per resource).
    const items = (await getDiscovery(db, workspaceId)).candidates.map((row) => ({id: row.id, ownerId}));

    const holder = await admin.reserve();
    await holder`begin`;
    await holder`select id from workspaces where id = ${workspaceId} for share`;
    // Admin B replaces the service principal's secret in Settings (it takes the workspace row first)...
    const replace = connectAzure(connect(), workspaceId, {tenantId: FAKE_TENANT, clientId: FAKE_CLIENT, clientSecret: `${FAKE_SECRET}-rotated`}, ACTOR);
    await waitersReach(1);
    // ...Admin A adds the group (its proposals and resources locked, then the plan check)...
    const bulk = addCandidates(connect(), workspaceId, {items}, ACTOR);
    await waitersReach(2);
    // ...and the daily job reads Azure (the connection row, then the open Azure proposals, then the resources).
    const daily = syncAzure(connect(), workspaceId, fakeAzure({resources: [siteRow('app-fleet-telemetry-prod', {group: 'rg-fleet'}), siteRow('app-fleet-telemetry-staging', {group: 'rg-fleet'})]}).send, LATER);
    await waitersReach(3, daily);
    await holder`commit`;
    holder.release();

    const [replaced, added, read] = await Promise.allSettled([replace, bulk, daily]);
    const dailyRead = read.status === 'fulfilled' ? (read.value?.error ?? 'ok') : outcome(read);
    expect(`replace: ${outcome(replaced)}; add: ${outcome(added)}; daily read: ${dailyRead}`).not.toContain(DEADLOCK);
  }, 60_000);

  it('ADV84C-08 (not caused by round 2) accepting an Entra ID SaaS candidate while an Admin reconnects Entra ID to another tenant: no deadlock', async () => {
    await connectEntra(db, workspaceId, {tenantId: TENANT_ID, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET}, ACTOR);
    const figma = newId();
    await db.insert(schema.proposals).values({id: figma, workspaceId, appId: null, source: SYNC_SOURCE.entraId, kind: PROPOSAL_KIND.saasApp, subjectKey: FIGMA, subjectName: 'Figma', evidence: `enterprise application ${FIGMA}`, proposedAt: NOW});
    await disconnectEntra(db, workspaceId, ACTOR);

    const holder = await admin.reserve();
    await holder`begin`;
    await holder`select id from workspaces where id = ${workspaceId} for share`;
    // Admin B connects Entra ID again, to another tenant (the plan check takes the workspace row, then the old tenant's
    // open proposals are ignored)...
    const reconnect = connectEntra(connect(), workspaceId, {tenantId: OTHER_TENANT, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET}, ACTOR);
    await waitersReach(1);
    // ...while Admin A accepts Figma in New this week (its proposal, then the plan check).
    const accept = decideProposal(connect(), workspaceId, figma, PROPOSAL_DECISION.accept, ACTOR, {ownerId});
    await waitersReach(2);
    await holder`commit`;
    holder.release();

    const [reconnected, accepted] = await Promise.allSettled([reconnect, accept]);
    expect(`reconnect: ${outcome(reconnected)}; accept: ${outcome(accepted)}`).not.toContain(DEADLOCK);
  }, 60_000);
});
