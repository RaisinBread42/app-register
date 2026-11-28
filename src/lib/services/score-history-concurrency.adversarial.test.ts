import {and, eq} from 'drizzle-orm';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import {ADVISORY_SEVERITY, ADVISORY_SOURCE, APP_KIND, AUDIT_ACTION, SCORE_CAUSE} from '@/lib/constants';
import {createDb, type AppDatabase} from '@/lib/db/client';
import {appDependencies, auditEvents, scoreSnapshots} from '@/lib/db/schema';
import {createApp} from './apps';
import {addDependency} from './dependencies';
import {replaceAdvisories} from './dependency-advisories';
import {createPerson} from './people';
import {recordScoreChange} from './score-history';
import {ensureDefaultWorkspace} from './workspaces';

/** ADV-33-7, kept as a regression test. Real Postgres only (PGlite is single-connection): TEST_POSTGRES_URL=postgres://... */
const url = process.env.TEST_POSTGRES_URL;
const ROUNDS = 10;

describe.skipIf(!url)('ADV-33 score history under concurrent follow-ups (real Postgres)', () => {
  let db: AppDatabase;
  let workspaceId: string;
  let ownerId: string;

  beforeAll(async () => {
    db = createDb(url!);
    workspaceId = await ensureDefaultWorkspace(db);
    ownerId = (await createPerson(db, workspaceId, {name: 'Owner', email: `owner-${crypto.randomUUID()}@example.test`})).id;
  });
  afterAll(async () => {
    await (db as unknown as {$client: {end: () => Promise<void>}}).$client.end();
  });

  it('ADV33-7 two follow-ups for the same app at once (a dependency check and a hosting edit) store one snapshot and one event for one change', async () => {
    const duplicated: string[] = [];
    for (let round = 0; round < ROUNDS; round++) {
      const app = await createApp(db, workspaceId, {name: `App ${crypto.randomUUID()}`, kind: APP_KIND.inHouse, ownerId});
      const dependency = await addDependency(db, workspaceId, app.id, {name: 'left-pad', currentVersion: '1.0.0'});
      await db.update(appDependencies).set({checkedAt: new Date(), latestVersion: '1.0.0', checkError: null}).where(eq(appDependencies.id, dependency.id));
      await recordScoreChange(db, workspaceId, app.id, SCORE_CAUSE.dependencyCheck);
      const count = async () => ({
        snapshots: (await db.select().from(scoreSnapshots).where(eq(scoreSnapshots.appId, app.id))).length,
        events: (await db.select().from(auditEvents).where(and(eq(auditEvents.appId, app.id), eq(auditEvents.action, AUDIT_ACTION.scoreChanged)))).length,
      });
      const before = await count();
      await replaceAdvisories(db, {id: dependency.id, workspaceId}, ADVISORY_SOURCE.osv, [{id: `GHSA-${round}aaa-bbbb-cccc`, aliases: [], severity: ADVISORY_SEVERITY.critical, summary: 'RCE'}]);
      await Promise.all([
        recordScoreChange(db, workspaceId, app.id, SCORE_CAUSE.dependencyCheck),
        recordScoreChange(db, workspaceId, app.id, SCORE_CAUSE.hostingEdit),
        recordScoreChange(db, workspaceId, app.id, SCORE_CAUSE.dailyCheck),
      ]);
      const after = await count();
      // One change (100 → 90): one more snapshot and one more event, whichever follow-up got there first.
      if (after.snapshots - before.snapshots !== 1 || after.events - before.events !== 1) {
        duplicated.push(`round ${round}: +${after.snapshots - before.snapshots} snapshots, +${after.events - before.events} events`);
      }
    }
    expect(duplicated, `${duplicated.length}/${ROUNDS} rounds stored the same change more than once`).toEqual([]);
  }, 120_000);
});
