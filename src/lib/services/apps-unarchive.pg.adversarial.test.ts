import {and, eq, isNull} from 'drizzle-orm';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import {afterAll, beforeAll, beforeEach, describe, expect, it} from 'vitest';
import {APP_KIND, PERSON_STATUS, REMOVED_PERSON_NAME} from '@/lib/constants';
import {MIGRATIONS_FOLDER, type AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import * as schema from '@/lib/db/schema';
import {archiveApp, createApp, unarchiveApp} from './apps';
import {removePersonalData} from './personal-data';
import {createPerson} from './people';

/**
 * [52] Real Postgres: unarchive share-locks the owner (assertActivePeople) the same way create does,
 * so a concurrent personal-data removal cannot leave an active app owned by "Removed person".
 * Runs only with ADV41_PG_URL (CI sets it for *.pg.adversarial.test.ts). Fictional data only.
 */
const URL = process.env.ADV41_PG_URL;
const TODAY = '2026-11-29';
const ACTOR = {name: 'Morgan Admin', keyId: null};

describe.skipIf(!URL)('ADV52 real Postgres: unarchive while the owner is being removed', () => {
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
    await db.insert(schema.workspaces).values({
      id: workspaceId,
      name: `ADV52 ${workspaceId}`,
      slug: `adv52-${workspaceId}`,
    });
  });

  async function waitForLockWaiters(count: number) {
    for (let i = 0; i < 400; i++) {
      const [row] =
        await admin`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`;
      if (row.n >= count) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`never saw ${count} lock waiters`);
  }

  async function holdPersonRow(personId: string) {
    const holder = await admin.reserve();
    await holder`begin`;
    await holder`select id from people where id = ${personId} for update`;
    return async () => {
      await holder`commit`;
      holder.release();
    };
  }

  const settle = <T,>(promise: Promise<T>) =>
    promise.then(
      (value) => ({ok: true as const, value}),
      (error: Error) => ({ok: false as const, error: error.message}),
    );

  it('[52] unarchive never restores an app onto a person whose personal data is being removed', async () => {
    const avery = await createPerson(db, workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    const app = await createApp(db, workspaceId, {name: 'Northwind Portal', kind: APP_KIND.saas, ownerId: avery.id});
    await archiveApp(db, workspaceId, app.id, ACTOR);

    const release = await holdPersonRow(avery.id);
    const removal = settle(removePersonalData(connect(), workspaceId, avery.id, ACTOR, TODAY));
    await waitForLockWaiters(1);
    const restore = settle(unarchiveApp(connect(), workspaceId, app.id, ACTOR, TODAY));
    await waitForLockWaiters(2);
    await release();
    await Promise.all([removal, restore]);

    const owned = await db
      .select({app: schema.apps.name, owner: schema.people.name, status: schema.people.status})
      .from(schema.apps)
      .innerJoin(schema.people, eq(schema.people.id, schema.apps.ownerId))
      .where(
        and(
          eq(schema.apps.workspaceId, workspaceId),
          isNull(schema.apps.archivedAt),
          eq(schema.people.name, REMOVED_PERSON_NAME),
        ),
      );
    const leftActive = await db
      .select({app: schema.apps.name, status: schema.people.status})
      .from(schema.apps)
      .innerJoin(schema.people, eq(schema.people.id, schema.apps.ownerId))
      .where(
        and(
          eq(schema.apps.workspaceId, workspaceId),
          isNull(schema.apps.archivedAt),
          eq(schema.people.status, PERSON_STATUS.left),
        ),
      );
    expect({activeOwnedByRemovedPerson: owned, activeOwnedByLeftPerson: leftActive}).toEqual({
      activeOwnedByRemovedPerson: [],
      activeOwnedByLeftPerson: [],
    });
  }, 60_000);
});
