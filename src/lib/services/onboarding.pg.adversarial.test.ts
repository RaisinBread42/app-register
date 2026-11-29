import {and, eq, notLike} from 'drizzle-orm';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import {afterAll, beforeAll, beforeEach, describe, expect, it} from 'vitest';
import {MIGRATIONS_FOLDER, type AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import * as schema from '@/lib/db/schema';
import {loadDemoData, removeDemoData} from './onboarding';
import {createPerson} from './people';

/**
 * ADV38 against real Postgres (PGlite runs one transaction at a time). Runs only with ADV38_PG_URL set to a
 * throwaway database. A third connection holds the workspace row (FOR NO KEY UPDATE, so foreign-key checks
 * still pass) so the two requests queue on it in a known order. Fictional data only.
 */
const URL = process.env.ADV38_PG_URL;
const TODAY = '2026-11-29';

describe.skipIf(!URL)('ADV38 real Postgres: demo data and real writes at the same moment', () => {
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
    await db.insert(schema.workspaces).values({id: workspaceId, name: `ADV38 ${workspaceId}`, slug: `adv38-${workspaceId}`});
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
    await holder`select id from workspaces where id = ${workspaceId} for no key update`;
    return async () => {
      await holder`commit`;
      holder.release();
    };
  }
  const settle = <T,>(promise: Promise<T>) => promise.then((value) => ({ok: true as const, value}), (error: Error) => ({ok: false as const, error: error.message}));
  const realPeople = () => db.select({id: schema.people.id}).from(schema.people).where(and(eq(schema.people.workspaceId, workspaceId), notLike(schema.people.email, '%@example.test')));
  const state = async () => {
    const [ws] = await db.select({demo: schema.workspaces.demoLoadedAt}).from(schema.workspaces).where(eq(schema.workspaces.id, workspaceId));
    return {isDemo: ws.demo !== null, realPeople: (await realPeople()).length};
  };

  it('ADV38-7a: a real person added while demo data is being loaded is never mixed in (person first in the queue)', async () => {
    const release = await holdWorkspaceRow();
    const person = settle(createPerson(connect(), workspaceId, {name: 'Real Person', email: 'real.person@example.org'}));
    await waitForLockWaiters(1);
    const load = settle(loadDemoData(connect(), workspaceId, TODAY));
    await waitForLockWaiters(2);
    await release();
    const [p, l] = await Promise.all([person, load]);
    const after = await state();
    expect({personOk: p.ok, loadOk: l.ok, mixed: after.isDemo && after.realPeople > 0}).toEqual({personOk: true, loadOk: false, mixed: false});
  }, 60_000);

  it('ADV38-7b: a real person added while demo data is being loaded is never mixed in (load first in the queue)', async () => {
    const release = await holdWorkspaceRow();
    const load = settle(loadDemoData(connect(), workspaceId, TODAY));
    await waitForLockWaiters(1);
    const person = settle(createPerson(connect(), workspaceId, {name: 'Real Person', email: 'real.person@example.org'}));
    await waitForLockWaiters(2);
    await release();
    const [l, p] = await Promise.all([load, person]);
    const after = await state();
    expect({loadOk: l.ok, personOk: p.ok, mixed: after.isDemo && after.realPeople > 0}).toEqual({loadOk: true, personOk: false, mixed: false});
  }, 60_000);

  it('ADV38-7c: removal racing a real person never deletes the real person', async () => {
    await loadDemoData(db, workspaceId, TODAY);
    const release = await holdWorkspaceRow();
    const remove = settle(removeDemoData(connect(), workspaceId));
    await waitForLockWaiters(1);
    const person = settle(createPerson(connect(), workspaceId, {name: 'Real Person', email: 'real.person@example.org'}));
    await waitForLockWaiters(2);
    await release();
    const [r, p] = await Promise.all([remove, person]);
    expect({removeOk: r.ok, personOk: p.ok, realPeople: (await realPeople()).length}).toEqual({removeOk: true, personOk: true, realPeople: 1});
  }, 60_000);
});
