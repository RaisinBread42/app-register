import {randomBytes} from 'node:crypto';
import {and, eq} from 'drizzle-orm';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {PROPOSAL_DECISION, PROPOSAL_KIND, PROPOSAL_STATUS, SOURCE_PROVIDER, SYNC_SOURCE} from '@/lib/constants';
import {MIGRATIONS_FOLDER, type AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import * as schema from '@/lib/db/schema';
import {decideProposal, propose} from './change-log';
import {addCandidates, findApplications, getDiscovery} from './discovery';
import {errorCode} from './errors';
import {createPerson} from './people';
import {addCredential} from './source-sync';
import {fakeCodeHosts} from './test/fake-code-hosts';

/**
 * [84] Adversarial against real Postgres (PGlite runs one transaction at a time). Runs only with ADV41_PG_URL set to a
 * throwaway database. A third connection holds a row lock so that two real service calls reach their own locks in a
 * known order; nothing in the services is changed or mocked. Code hosts are fakes; every name and token is fictional.
 */
const URL = process.env.ADV41_PG_URL;
const TOKEN = 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop';
const ACTOR = {name: 'Morgan Admin', keyId: null, userId: null};
const NOW = new Date('2026-12-05T09:00:00Z');
/** Postgres: deadlock detected. */
const DEADLOCK = '40P01';

describe.skipIf(!URL)('[84] adversarial: real Postgres, two requests at once', () => {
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
    await db.insert(schema.workspaces).values({id: workspaceId, name: `ADV84 ${workspaceId}`, slug: `adv84-${workspaceId}`});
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

  it('ADV84-10 "Add N applications" and an accept in New this week of the same Entra ID SaaS candidate at once: no deadlock (no 500)', async () => {
    await propose(db, workspaceId, {appId: null, source: SYNC_SOURCE.entraId, kind: PROPOSAL_KIND.saasApp, subjectKey: 'entra-fictional-crm', subjectName: 'Fictional CRM', evidence: 'Entra ID', proposedAt: NOW});
    const [candidate] = (await getDiscovery(db, workspaceId)).candidates;
    // Another request holds the workspace row for a moment (any app add does: the plan check).
    const holder = await admin.reserve();
    await holder`begin`;
    await holder`select id from workspaces where id = ${workspaceId} for no key update`;
    // The bulk add (Admin A, the review) reaches the plan check and waits...
    const bulk = addCandidates(connect(), workspaceId, {items: [{id: candidate.id, ownerId}]}, ACTOR);
    await waitersReach(1);
    // ...while Admin B accepts the same candidate in New this week: it locks the proposal, then waits for the plan check.
    const single = decideProposal(connect(), workspaceId, candidate.id, PROPOSAL_DECISION.accept, {...ACTOR, name: 'Riley Admin'}, {ownerId});
    await waitersReach(2);
    await holder`commit`;
    holder.release();
    const results = (await Promise.allSettled([bulk, single])).map(outcome);
    expect(results).not.toContain(DEADLOCK);
  }, 60_000);

  it('ADV84-11 "Find my applications" while the same repository is being added: it is not proposed again (a candidate is proposed once, ever)', async () => {
    await addCredential(db, workspaceId, {provider: SOURCE_PROVIDER.github, label: 'Harbour org', token: TOKEN, organization: 'harbour-digital'}, ACTOR);
    const hosts = fakeCodeHosts([{name: 'harbour-bookings', author: 'priya@example.test', dependencies: {react: '^19.0.0'}}]);
    await findApplications(db, workspaceId, hosts.send, NOW);
    const [candidate] = (await getDiscovery(db, workspaceId)).candidates;
    const [found] = await db.select({id: schema.discoveredRepositories.id}).from(schema.discoveredRepositories).where(eq(schema.discoveredRepositories.workspaceId, workspaceId));
    // A third connection holds the found repository's row: the add and the find both write it, in that order.
    const holder = await admin.reserve();
    await holder`begin`;
    await holder`select id from discovered_repositories where id = ${found.id} for update`;
    const add = addCandidates(connect(), workspaceId, {items: [{id: candidate.id}]}, ACTOR);
    await waitersReach(1);
    const find = findApplications(connect(), workspaceId, hosts.send, NOW);
    await waitersReach(2);
    await holder`commit`;
    holder.release();
    const [added, refound] = await Promise.allSettled([add, find]);
    expect([added.status, refound.status]).toEqual(['fulfilled', 'fulfilled']);
    const open = await db
      .select({id: schema.proposals.id})
      .from(schema.proposals)
      .where(and(eq(schema.proposals.workspaceId, workspaceId), eq(schema.proposals.kind, PROPOSAL_KIND.repositoryApp), eq(schema.proposals.status, PROPOSAL_STATUS.open)));
    const review = (await getDiscovery(db, workspaceId)).candidates.map((row) => row.name);
    expect({open: open.length, review}).toEqual({open: 0, review: []});
  }, 60_000);
});
