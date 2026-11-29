import {and, eq} from 'drizzle-orm';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import {afterAll, beforeAll, beforeEach, describe, expect, it} from 'vitest';
import {AUDIT_ACTION, SCORING_VERSION} from '@/lib/constants';
import {MIGRATIONS_FOLDER, type AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import * as schema from '@/lib/db/schema';
import {areNoticeSummariesEnabled, setNoticeSummaries} from './notice-summary-settings';
import {setScoringVersion} from './scoring-settings';

/**
 * ADV46 against real Postgres (PGlite runs one transaction at a time). Runs only with ADV46_PG_URL set to a throwaway
 * database. A third connection holds the workspace row (FOR UPDATE) so two Admins' "turn it on" requests both read the
 * setting before either writes, as two quick clicks or two tabs can. Contract: setNoticeSummaries' doc comment ("Choosing
 * what is already set changes nothing, so a repeat is harmless") and docs/api.md ("a repeat changes nothing").
 * Fictional data only.
 */
const URL = process.env.ADV46_PG_URL;
const ACTOR = {name: 'Morgan Admin', keyId: null};
const OTHER = {name: 'Quinn Admin', keyId: null};

describe.skipIf(!URL)('ADV46 real Postgres: two Admins turn notice summaries on at the same moment', () => {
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
    await db.insert(schema.workspaces).values({id: workspaceId, name: `ADV46 ${workspaceId}`, slug: `adv46-${workspaceId}`});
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
  async function holdWorkspaceRow() {
    const holder = await admin.reserve();
    await holder`begin`;
    await holder`select id from workspaces where id = ${workspaceId} for update`;
    return async () => {
      await holder`commit`;
      holder.release();
    };
  }
  const eventsOf = (action: string) =>
    db.select({from: schema.auditEvents.fromValue, to: schema.auditEvents.toValue, actor: schema.auditEvents.actor}).from(schema.auditEvents).where(and(eq(schema.auditEvents.workspaceId, workspaceId), eq(schema.auditEvents.action, action)));

  it('ADV46-15: two "turn it on" requests at once record one change, not two "off → on" events for a single switch', async () => {
    const release = await holdWorkspaceRow();
    const first = setNoticeSummaries(connect(), workspaceId, {isEnabled: true}, ACTOR);
    const second = setNoticeSummaries(connect(), workspaceId, {isEnabled: true}, OTHER);
    await waitForLockWaiters(2);
    await release();
    expect(await Promise.all([first, second])).toEqual([true, true]);
    expect(await areNoticeSummariesEnabled(db, workspaceId)).toBe(true);
    expect(await eventsOf(AUDIT_ACTION.noticeSummariesChanged)).toHaveLength(1);
  });

  it('ADV46-16 (not caused by [46]): the same race in the scoring switch it was copied from records two "v1 → v2" events', async () => {
    const release = await holdWorkspaceRow();
    const note = 'Approved by Jordan Lee, 28 Nov 2026';
    const first = setScoringVersion(connect(), workspaceId, {version: SCORING_VERSION.v2, note}, ACTOR);
    const second = setScoringVersion(connect(), workspaceId, {version: SCORING_VERSION.v2, note}, OTHER);
    await waitForLockWaiters(2);
    await release();
    await Promise.all([first, second]);
    expect(await eventsOf(AUDIT_ACTION.scoringChanged)).toHaveLength(1);
  });
});
