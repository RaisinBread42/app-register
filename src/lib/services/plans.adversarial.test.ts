import {beforeEach, describe, expect, it} from 'vitest';
import {APP_KIND, FREE_PLAN_LIMIT, PLAN} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {OPERATOR_ACTOR, SYSTEM_ACTOR} from './actor';
import {archiveApp, createApp, listActiveApps, unarchiveApp} from './apps';
import {PlanLimitError} from './errors';
import {createPerson} from './people';
import {setWorkspacePlan} from './plans';

/** [83] Adversarial: ways past the free plan's limit that the PR's tests do not try. Fictional data only. */

describe('[83] adversarial: plan limits', () => {
  let t: TestDb;
  let ownerId: string;

  beforeEach(async () => {
    t = await createTestDb();
    await setWorkspacePlan(t.db, t.workspaceId, PLAN.free, OPERATOR_ACTOR);
    ownerId = (await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'})).id;
  });

  const addApp = (name: string) => createApp(t.db, t.workspaceId, {name, kind: APP_KIND.saas, ownerId});

  /**
   * The database as unarchiveApp sees it, with other requests landing between its read of the app (outside the
   * transaction) and its transaction: the moment two people click at once.
   */
  function withWritesBeforeTransaction(db: AppDatabase, between: () => Promise<void>): AppDatabase {
    let isFirst = true;
    return new Proxy(db, {
      get(target, prop) {
        const value = Reflect.get(target, prop, target) as unknown;
        if (prop === 'transaction') {
          return async (...args: unknown[]) => {
            if (isFirst) {
              isFirst = false;
              await between();
            }
            return (value as (...a: unknown[]) => unknown).apply(target, args);
          };
        }
        return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
      },
    });
  }

  // AC2: the free plan allows 10 active applications. unarchiveApp decides whether the app adds one from a read made
  // before its transaction (apps.ts: `app.archivedAt ? 1 : 0`), then restores whatever the locked row says.
  it('ADV83-01 AC2: an unarchive that read the app while active, then restores it after it was archived and its place taken, is refused', async () => {
    const ids: string[] = [];
    for (let n = 1; n <= FREE_PLAN_LIMIT.apps; n += 1) {
      ids.push((await addApp(`Fictional App ${n}`)).id);
    }
    // Another member archives the app and a third adds a new one, between the unarchive's read and its transaction.
    const racing = withWritesBeforeTransaction(t.db, async () => {
      await archiveApp(t.db, t.workspaceId, ids[0], SYSTEM_ACTOR);
      await addApp('Slot Taker');
    });
    const outcome = await unarchiveApp(racing, t.workspaceId, ids[0], SYSTEM_ACTOR).then(
      () => null,
      (error: unknown) => error,
    );
    expect(await listActiveApps(t.db, t.workspaceId)).toHaveLength(FREE_PLAN_LIMIT.apps);
    expect(outcome).toBeInstanceOf(PlanLimitError);
  });
});
