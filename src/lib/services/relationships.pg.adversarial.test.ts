import {and, asc, eq} from 'drizzle-orm';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import {afterAll, beforeAll, beforeEach, describe, expect, it} from 'vitest';
import {APP_KIND, AUDIT_ACTION, RELATIONSHIP_TARGET, RELATIONSHIP_VERIFICATION} from '@/lib/constants';
import {MIGRATIONS_FOLDER, type AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import * as schema from '@/lib/db/schema';
import type {Actor} from './actor';
import {archiveApp, createApp} from './apps';
import {createPerson} from './people';
import {addRelationship} from './relationships';

/**
 * ADV44 against real Postgres (PGlite runs one transaction at a time, so it cannot show this).
 * Runs only with ADV44_PG_URL set to a throwaway database. A third connection holds the target app's row
 * (FOR UPDATE), so the add waits at its foreign-key check, after it has read that its app is active: the
 * archive then runs in that gap, the same way every time. Fictional data only.
 */
const URL = process.env.ADV44_PG_URL;
const ACTOR: Actor = {name: 'Morgan Admin', keyId: null};

describe.skipIf(!URL)('ADV44 real Postgres concurrency', () => {
  const clients: postgres.Sql[] = [];
  const connect = () => {
    const client = postgres(URL!, {max: 1, onnotice: () => {}});
    clients.push(client);
    return drizzle(client, {schema}) as unknown as AppDatabase;
  };
  let admin: postgres.Sql;
  let db: AppDatabase;
  let workspaceId: string;
  let portal: string;
  let billing: string;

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
    await db.insert(schema.workspaces).values({id: workspaceId, name: `ADV44 ${workspaceId}`, slug: `adv44-${workspaceId}`});
    const ownerId = (await createPerson(db, workspaceId, {name: 'Avery Owner', email: `avery.${workspaceId}@example.test`})).id;
    portal = (await createApp(db, workspaceId, {name: 'Customer Portal', kind: APP_KIND.inHouse, ownerId})).id;
    billing = (await createApp(db, workspaceId, {name: 'Billing Service', kind: APP_KIND.inHouse, ownerId})).id;
  });

  async function waitForLockWaiters(count: number) {
    for (let i = 0; i < 200; i++) {
      const [row] = await admin`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`;
      if (row.n >= count) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`never saw ${count} lock waiters`);
  }
  async function holdAppRow(appId: string) {
    const holder = await admin.reserve();
    await holder`begin`;
    await holder`select id from apps where id = ${appId} for update`;
    return async () => {
      await holder`commit`;
      holder.release();
    };
  }

  it('ADV44-30: an app archived while a relationship is being added to it does not end up with a relationship added after its archiving', async () => {
    const release = await holdAppRow(billing);
    const add = addRelationship(connect(), workspaceId, portal, {targetKind: RELATIONSHIP_TARGET.app, targetAppId: billing, verification: RELATIONSHIP_VERIFICATION.person}, ACTOR).then(
      () => 'added',
      (error: Error) => error.message,
    );
    await waitForLockWaiters(1);
    // The add now holds the portal's row, so the archive waits for it instead of slipping into the gap.
    const archive = archiveApp(connect(), workspaceId, portal);
    await waitForLockWaiters(2);
    await release();
    const outcome = await add;
    await archive;
    const events = (
      await db
        .select({action: schema.auditEvents.action})
        .from(schema.auditEvents)
        .where(and(eq(schema.auditEvents.workspaceId, workspaceId), eq(schema.auditEvents.appId, portal)))
        .orderBy(asc(schema.auditEvents.seq))
    ).map((row) => row.action);
    // docs/api.md: "An archived app's relationships cannot be changed until it is unarchived."
    expect({outcome, lastEvent: events.at(-1)}).not.toEqual({outcome: 'added', lastEvent: AUDIT_ACTION.relationshipAdded});
  }, 60_000);
});
