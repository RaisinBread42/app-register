import {and, asc, eq} from 'drizzle-orm';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import {ADVISORY_SEVERITY, ADVISORY_SOURCE, APP_KIND, AUDIT_ACTION, SCORE_CAUSE} from '@/lib/constants';
import {createDb, type AppDatabase} from '@/lib/db/client';
import {appDependencies, auditEvents, scoreSnapshots} from '@/lib/db/schema';
import {createApp} from './apps';
import {addDependency} from './dependencies';
import {replaceAdvisories} from './dependency-advisories';
import {createPerson} from './people';
import {recordScoreChange, scoreHistory} from './score-history';
import {ensureDefaultWorkspace} from './workspaces';

/**
 * [54] Real Postgres: two follow-ups on one app at once, with a data change between them.
 * History order and reasons must match what each compared against under the lock (not created_at).
 * Runs with TEST_POSTGRES_URL (CI "Concurrency suites on real Postgres"). Fictional data only.
 */
const url = process.env.TEST_POSTGRES_URL;
const flaw = {id: 'GHSA-aaaa-bbbb-cccc', aliases: [], severity: ADVISORY_SEVERITY.critical, summary: 'Remote code execution'};

describe.skipIf(!url)('ADV54 score snapshot order under concurrent follow-ups (real Postgres)', () => {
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

  it('[54] AC1/AC2: two follow-ups at once with a data change between them keep history order and reasons aligned with each write', async () => {
    const app = await createApp(db, workspaceId, {name: `App ${crypto.randomUUID()}`, kind: APP_KIND.inHouse, ownerId});
    const dependency = await addDependency(db, workspaceId, app.id, {name: 'left-pad', currentVersion: '1.0.0'});
    await db.update(appDependencies).set({checkedAt: new Date(), latestVersion: '1.0.0', checkError: null}).where(eq(appDependencies.id, dependency.id));
    await recordScoreChange(db, workspaceId, app.id, SCORE_CAUSE.dependencyCheck);

    await replaceAdvisories(db, {id: dependency.id, workspaceId}, ADVISORY_SOURCE.osv, [flaw]);
    const snapshotsBefore = (await db.select({id: scoreSnapshots.id}).from(scoreSnapshots).where(eq(scoreSnapshots.appId, app.id))).length;
    // First follow-up stores 100 → 90; the second waits for that write, clears the advisory, then stores 90 → 100.
    await Promise.all([
      recordScoreChange(db, workspaceId, app.id, SCORE_CAUSE.dependencyCheck),
      (async () => {
        for (let i = 0; i < 400; i++) {
          const n = (await db.select({id: scoreSnapshots.id}).from(scoreSnapshots).where(eq(scoreSnapshots.appId, app.id))).length;
          if (n > snapshotsBefore) {
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
        await replaceAdvisories(db, {id: dependency.id, workspaceId}, ADVISORY_SOURCE.osv, []);
        await recordScoreChange(db, workspaceId, app.id, SCORE_CAUSE.hostingEdit);
      })(),
    ]);

    const history = await scoreHistory(db, workspaceId, app.id);
    const scores = history.map((row) => row.score);
    expect(scores.slice(-2)).toEqual([90, 100]);
    expect(history.at(-2)?.reason).toBe('Dependency check: new: Critical advisory in left-pad 1.0.0 (−10)');
    expect(history.at(-1)?.reason).toBe('Hosting edited: gone: Critical advisory in left-pad 1.0.0 (+10)');

    const notes = (
      await db
        .select({note: auditEvents.note})
        .from(auditEvents)
        .where(and(eq(auditEvents.appId, app.id), eq(auditEvents.action, AUDIT_ACTION.scoreChanged)))
        .orderBy(asc(auditEvents.seq))
    ).map((row) => row.note);
    expect(notes.slice(-2)).toEqual([history.at(-2)?.reason, history.at(-1)?.reason]);

    const rows = await db
      .select({seq: scoreSnapshots.seq, createdAt: scoreSnapshots.createdAt, score: scoreSnapshots.score})
      .from(scoreSnapshots)
      .where(eq(scoreSnapshots.appId, app.id))
      .orderBy(asc(scoreSnapshots.seq));
    expect(rows.map((row) => row.score).slice(-2)).toEqual([90, 100]);
    expect(rows.at(-2)!.seq).toBeLessThan(rows.at(-1)!.seq);
  }, 120_000);
});
