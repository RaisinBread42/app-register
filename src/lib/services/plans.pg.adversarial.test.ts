import {randomBytes} from 'node:crypto';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import {afterAll, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, HTTP_STATUS, PLAN, PLAN_LIMIT_ERROR, RESOURCE_KIND} from '@/lib/constants';
import {MIGRATIONS_FOLDER, type AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import * as schema from '@/lib/db/schema';
import {OPERATOR_ACTOR, SYSTEM_ACTOR} from './actor';
import {createApp} from './apps';
import {errorCode} from './errors';
import {runOnce} from './idempotency';
import {createPerson} from './people';
import {setWorkspacePlan} from './plans';
import {addCredential} from './source-sync';

/**
 * [83] Real Postgres: two writes through the API at the same moment. handle() runs each write in runOnce, which first
 * claims the Idempotency-Key (an insert with a foreign key to the workspace: FOR KEY SHARE on its row). The plan check
 * then takes FOR UPDATE on that same row, which waits for the other request's KEY SHARE: each waits for the other.
 * Runs only with ADV41_PG_URL (CI sets it for *.pg.adversarial.test.ts). Fictional data only.
 */
const URL = process.env.ADV41_PG_URL;
/** Postgres: deadlock detected. */
const DEADLOCK = '40P01';
const TOKEN = 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop';

describe.skipIf(!URL)('ADV83 real Postgres: the plan check under two requests at once', () => {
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
    // A workspace from before plans (no plan stored): what every UAT workspace is after the migration.
    workspaceId = newId();
    await db.insert(schema.workspaces).values({id: workspaceId, name: `ADV83 ${workspaceId}`, slug: `adv83-${workspaceId}`});
    ownerId = (await createPerson(db, workspaceId, {name: 'Avery Owner', email: 'avery@example.test'})).id;
  });

  /** Two API writes whose keys are both claimed before either runs its service: two clicks a few milliseconds apart. */
  async function twoAtOnce(write: (tx: AppDatabase, n: number) => Promise<{id: string}>) {
    let arrived = 0;
    let release!: () => void;
    const bothClaimed = new Promise<void>((resolve) => (release = resolve));
    const call = (n: number) =>
      runOnce(db, workspaceId, newId(), {method: 'POST', path: '/api/adv83', body: String(n)}, async (tx) => {
        arrived += 1;
        if (arrived === 2) {
          release();
        }
        await bothClaimed;
        const {id} = await write(tx, n);
        return {status: HTTP_STATUS.created, body: {id}, resource: {kind: RESOURCE_KIND.app, id}};
      });
    const results = await Promise.allSettled([call(1), call(2)]);
    return results.map((result) => (result.status === 'fulfilled' ? 'ok' : (errorCode(result.reason) ?? 'error')));
  }

  it('ADV83-02 two applications added at once to a workspace with no limit are both added (no deadlock, no 500)', async () => {
    const outcomes = await twoAtOnce((tx, n) => createApp(tx, workspaceId, {name: `Fictional App ${n}`, kind: APP_KIND.saas, ownerId}));
    expect(outcomes).not.toContain(DEADLOCK);
    expect(outcomes).toEqual(['ok', 'ok']);
  }, 30_000);

  it('ADV83-03 AC3: two sources connected at once on the free plan: one is added, the other refused with plan-limit-sources (not a deadlock)', async () => {
    await setWorkspacePlan(db, workspaceId, PLAN.free, OPERATOR_ACTOR);
    const outcomes = await twoAtOnce((tx, n) => addCredential(tx, workspaceId, {label: `Code host ${n}`, token: TOKEN}, SYSTEM_ACTOR));
    expect([...outcomes].sort()).toEqual(['ok', PLAN_LIMIT_ERROR.sources].sort());
  }, 30_000);
});
