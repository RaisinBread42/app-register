import {randomBytes} from 'node:crypto';
import {and, eq, isNull} from 'drizzle-orm';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import {afterAll, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {HTTP_STATUS, PLAN, PLAN_LIMIT_ERROR, PROPOSAL_DECISION, PROPOSAL_KIND, PROPOSAL_STATUS, RESOURCE_KIND} from '@/lib/constants';
import {MIGRATIONS_FOLDER, type AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import * as schema from '@/lib/db/schema';
import {OPERATOR_ACTOR, SYSTEM_ACTOR} from './actor';
import {decideProposal, listChanges} from './change-log';
import {connectEntra, syncEntra} from './entra-sync';
import {errorCode} from './errors';
import {runOnce} from './idempotency';
import {createPerson} from './people';
import {setWorkspacePlan} from './plans';
import {addCredential} from './source-sync';
import {CLIENT_ID, CLIENT_SECRET, FIGMA, fakeEntra, signIns, TENANT_APPS, TENANT_ID} from './test/fake-entra';

/**
 * ADV87 real Postgres: a person accepts a new SaaS app while the nightly Entra ID read (or Check now) is writing.
 * Runs only with ADV41_PG_URL (CI sets it for *.pg.adversarial.test.ts). Fictional data only; Microsoft is the fake.
 */
const URL = process.env.ADV41_PG_URL;
const ACTOR = {name: 'Morgan Admin', keyId: null, userId: null};
const NIGHT = new Date('2026-12-05T05:17:00Z');
const NEXT_NIGHT = new Date('2026-12-06T05:17:00Z');
const THIRD_NIGHT = new Date('2026-12-07T05:17:00Z');

describe.skipIf(!URL)('ADV87 real Postgres: accepting a new SaaS app while Entra ID is being read', () => {
  let client: postgres.Sql;
  let db: AppDatabase;
  let workspaceId: string;
  let ownerId: string;

  beforeAll(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    client = postgres(URL!, {max: 6, onnotice: () => {}});
    db = drizzle(client, {schema}) as unknown as AppDatabase;
    await migrate(db as never, {migrationsFolder: MIGRATIONS_FOLDER});
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await client.end();
  });
  beforeEach(async () => {
    workspaceId = newId();
    await db.insert(schema.workspaces).values({id: workspaceId, name: `ADV87 ${workspaceId}`, slug: `adv87-${workspaceId}`});
    ownerId = (await createPerson(db, workspaceId, {name: 'Avery Owner', email: 'avery@example.test'})).id;
    await connectEntra(db, workspaceId, {tenantId: TENANT_ID, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET}, ACTOR);
    await syncEntra(db, workspaceId, fakeEntra(TENANT_APPS, signIns(FIGMA, 14)).send, NIGHT);
  });

  /** Waits until some session of this database waits on a row lock (the read's write is blocked by the accept). */
  async function untilBlocked(): Promise<boolean> {
    for (let tries = 0; tries < 100; tries += 1) {
      const [row] = await client`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`;
      if (row.n > 0) {
        return true;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return false;
  }

  it('ADV87-11 the accepted app stays linked to its Entra app and is not proposed a second time', async () => {
    const [figma] = await db.select().from(schema.proposals).where(and(eq(schema.proposals.workspaceId, workspaceId), eq(schema.proposals.subjectKey, FIGMA)));
    let accepted!: () => void;
    let release!: () => void;
    const isAccepted = new Promise<void>((resolve) => (accepted = resolve));
    const released = new Promise<void>((resolve) => (release = resolve));
    // The person's accept has written (app created, Entra app linked) and is committing...
    const accept = db.transaction(async (tx) => {
      await decideProposal(tx, workspaceId, figma.id, PROPOSAL_DECISION.accept, ACTOR, {ownerId});
      accepted();
      await released;
    });
    await isAccepted;
    // ...while the nightly read, which looked before that commit, writes what it saw.
    const read = syncEntra(db, workspaceId, fakeEntra(TENANT_APPS, signIns(FIGMA, 15)).send, NEXT_NIGHT);
    expect(await untilBlocked()).toBe(true);
    release();
    await accept;
    expect(await read).toMatchObject({isOk: true});

    const [app] = await db.select({id: schema.apps.id}).from(schema.apps).where(eq(schema.apps.workspaceId, workspaceId));
    const [link] = await db.select({appId: schema.entraApps.appId}).from(schema.entraApps).where(and(eq(schema.entraApps.workspaceId, workspaceId), eq(schema.entraApps.entraAppId, FIGMA)));
    const figmaProposals = await db.select({status: schema.proposals.status, appId: schema.proposals.appId}).from(schema.proposals).where(and(eq(schema.proposals.workspaceId, workspaceId), eq(schema.proposals.subjectKey, FIGMA)));
    // One proposal, accepted, about the app it became; the Entra app linked to that app.
    expect({link: link.appId, proposals: figmaProposals}).toEqual({link: app.id, proposals: [{status: PROPOSAL_STATUS.accepted, appId: app.id}]});
  }, 60_000);

  it('ADV87-12 after that race, New this week never asks again to add an app that is already in the register', async () => {
    const [figma] = await db.select().from(schema.proposals).where(and(eq(schema.proposals.workspaceId, workspaceId), eq(schema.proposals.subjectKey, FIGMA)));
    let accepted!: () => void;
    let release!: () => void;
    const isAccepted = new Promise<void>((resolve) => (accepted = resolve));
    const released = new Promise<void>((resolve) => (release = resolve));
    const accept = db.transaction(async (tx) => {
      await decideProposal(tx, workspaceId, figma.id, PROPOSAL_DECISION.accept, ACTOR, {ownerId});
      accepted();
      await released;
    });
    await isAccepted;
    const read = syncEntra(db, workspaceId, fakeEntra(TENANT_APPS, signIns(FIGMA, 15)).send, NEXT_NIGHT);
    await untilBlocked();
    release();
    await accept;
    await read;
    // The next night reads again normally.
    await syncEntra(db, workspaceId, fakeEntra(TENANT_APPS, signIns(FIGMA, 15)).send, THIRD_NIGHT);
    const open = (await listChanges(db, workspaceId, THIRD_NIGHT)).proposals.filter((proposal) => proposal.kind === PROPOSAL_KIND.saasApp).map((proposal) => proposal.subjectName);
    expect(open).toEqual(['Slack']);
  }, 60_000);
});

describe.skipIf(!URL)('ADV87 real Postgres: [83] Entra ID as the free plan\'s one connected source, under two requests at once', () => {
  let client: postgres.Sql;
  let db: AppDatabase;
  let workspaceId: string;
  const CREDENTIALS = {tenantId: TENANT_ID, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET};

  beforeAll(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    client = postgres(URL!, {max: 6, onnotice: () => {}});
    db = drizzle(client, {schema}) as unknown as AppDatabase;
    await migrate(db as never, {migrationsFolder: MIGRATIONS_FOLDER});
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await client.end();
  });
  beforeEach(async () => {
    workspaceId = newId();
    await db.insert(schema.workspaces).values({id: workspaceId, name: `ADV87 ${workspaceId}`, slug: `adv87-${workspaceId}`});
    await setWorkspacePlan(db, workspaceId, PLAN.free, OPERATOR_ACTOR);
  });

  /** Two API writes whose Idempotency-Keys are both claimed before either runs its service (the [83] pattern). */
  async function twoAtOnce(writes: ((tx: AppDatabase) => Promise<unknown>)[]) {
    let arrived = 0;
    let release!: () => void;
    const bothClaimed = new Promise<void>((resolve) => (release = resolve));
    const call = (write: (tx: AppDatabase) => Promise<unknown>) =>
      runOnce(db, workspaceId, newId(), {method: 'POST', path: '/api/adv87', body: String(Math.random())}, async (tx) => {
        arrived += 1;
        if (arrived === writes.length) {
          release();
        }
        await bothClaimed;
        await write(tx);
        return {status: HTTP_STATUS.created, body: {}, resource: {kind: RESOURCE_KIND.entraConnection, id: workspaceId}};
      });
    const results = await Promise.allSettled(writes.map(call));
    return results.map((result) => (result.status === 'fulfilled' ? 'ok' : (errorCode(result.reason) ?? (result.reason as Error).name)));
  }

  const liveSources = async () => {
    const tokens = await db.select().from(schema.sourceCredentials).where(and(eq(schema.sourceCredentials.workspaceId, workspaceId), isNull(schema.sourceCredentials.revokedAt)));
    const entra = await db.select().from(schema.entraConnections).where(and(eq(schema.entraConnections.workspaceId, workspaceId), isNull(schema.entraConnections.disconnectedAt)));
    return tokens.length + entra.length;
  };

  it('ADV87-15 connecting Entra ID and adding a code-host token at the same moment: one is added, the other refused (never two sources, never a deadlock)', async () => {
    const outcomes = await twoAtOnce([(tx) => connectEntra(tx, workspaceId, CREDENTIALS, ACTOR), (tx) => addCredential(tx, workspaceId, {label: 'Code host', token: 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop'}, SYSTEM_ACTOR)]);
    expect([...outcomes].sort()).toEqual(['ok', PLAN_LIMIT_ERROR.sources].sort());
    expect(await liveSources()).toBe(1);
  }, 30_000);

  it('ADV87-16 two Connect clicks at the same moment: Entra ID ends up connected once, and neither click is a 500', async () => {
    const outcomes = await twoAtOnce([(tx) => connectEntra(tx, workspaceId, CREDENTIALS, ACTOR), (tx) => connectEntra(tx, workspaceId, CREDENTIALS, ACTOR)]);
    expect(outcomes).not.toContain('40P01');
    expect(outcomes).toContain('ok');
    expect(await liveSources()).toBe(1);
  }, 30_000);
});
