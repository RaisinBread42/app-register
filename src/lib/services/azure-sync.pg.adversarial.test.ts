import {randomBytes} from 'node:crypto';
import {eq} from 'drizzle-orm';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import {afterAll, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {HTTP_STATUS, PLAN, PLAN_LIMIT_ERROR, RESOURCE_KIND} from '@/lib/constants';
import {MIGRATIONS_FOLDER, type AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import * as schema from '@/lib/db/schema';
import {OPERATOR_ACTOR, SYSTEM_ACTOR} from './actor';
import {connectAzure} from './azure-sync';
import {errorCode} from './errors';
import {runOnce} from './idempotency';
import {setWorkspacePlan} from './plans';
import {addCredential} from './source-sync';
import {FAKE_CLIENT, FAKE_SECRET, FAKE_TENANT} from './test/fake-azure';

/**
 * [86] Adversarial, real Postgres: two connects through runOnce at the same moment (two Admins, or two tabs, each with
 * its own Idempotency-Key). Runs only with ADV41_PG_URL. Fictional data only.
 */
const URL = process.env.ADV41_PG_URL;
const DEADLOCK = '40P01';
const TOKEN = 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop';
const CONNECTION = {tenantId: FAKE_TENANT, clientId: FAKE_CLIENT, clientSecret: FAKE_SECRET};

describe.skipIf(!URL)('ADV86 real Postgres: Azure connect under two requests at once', () => {
  let client: postgres.Sql;
  let db: AppDatabase;
  let workspaceId: string;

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
    await db.insert(schema.workspaces).values({id: workspaceId, name: `ADV86 ${workspaceId}`, slug: `adv86-${workspaceId}`});
  });

  /** Two API writes whose keys are both claimed before either runs its service. */
  async function twoAtOnce(write: (tx: AppDatabase, n: number) => Promise<unknown>) {
    let arrived = 0;
    let release!: () => void;
    const bothClaimed = new Promise<void>((resolve) => (release = resolve));
    const call = (n: number) =>
      runOnce(db, workspaceId, newId(), {method: 'POST', path: '/api/adv86', body: String(n)}, async (tx) => {
        arrived += 1;
        if (arrived === 2) {
          release();
        }
        await bothClaimed;
        await write(tx, n);
        return {status: HTTP_STATUS.ok, body: {}, resource: {kind: RESOURCE_KIND.azureConnection, id: workspaceId}};
      });
    const results = await Promise.allSettled([call(1), call(2)]);
    return results.map((result) => (result.status === 'fulfilled' ? 'ok' : (errorCode(result.reason) ?? (result.reason as Error).name)));
  }

  it('ADV86-10 two first connects at once on a workspace with no limit: the second replaces the first (connectAzure: "Connects Azure, or replaces")', async () => {
    const outcomes = await twoAtOnce((tx, n) => connectAzure(tx, workspaceId, {...CONNECTION, clientSecret: `${FAKE_SECRET}${n}AAA`}, SYSTEM_ACTOR));
    expect(outcomes).not.toContain(DEADLOCK);
    expect(outcomes).toEqual(['ok', 'ok']);
  }, 30_000);

  it('ADV86-11 two first connects at once on the free plan: the second is a replace, which "adds nothing", so it is not refused by the plan', async () => {
    await setWorkspacePlan(db, workspaceId, PLAN.free, OPERATOR_ACTOR);
    const outcomes = await twoAtOnce((tx, n) => connectAzure(tx, workspaceId, {...CONNECTION, clientSecret: `${FAKE_SECRET}${n}AAA`}, SYSTEM_ACTOR));
    expect(outcomes).toEqual(['ok', 'ok']);
  }, 30_000);

  it('ADV86-12 [83] AC2: Azure and a GitHub token connected at once on the free plan: exactly one is added', async () => {
    await setWorkspacePlan(db, workspaceId, PLAN.free, OPERATOR_ACTOR);
    const outcomes = await twoAtOnce((tx, n) =>
      n === 1 ? connectAzure(tx, workspaceId, CONNECTION, SYSTEM_ACTOR) : addCredential(tx, workspaceId, {label: 'Code host', token: TOKEN}, SYSTEM_ACTOR),
    );
    expect(outcomes).not.toContain(DEADLOCK);
    expect([...outcomes].sort()).toEqual(['ok', PLAN_LIMIT_ERROR.sources].sort());
    const azure = await db.select().from(schema.azureConnections).where(eq(schema.azureConnections.workspaceId, workspaceId));
    const tokens = await db.select().from(schema.sourceCredentials).where(eq(schema.sourceCredentials.workspaceId, workspaceId));
    expect(azure.length + tokens.length).toBe(1);
  }, 30_000);
});
