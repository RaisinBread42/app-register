import {and, asc, eq, sql} from 'drizzle-orm';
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
 * [54] Real Postgres: two follow-ups on one app at once, with a data change between them, where the one that began
 * first writes last (so created_at runs against write order). History order and reasons must match what each compared
 * against under the lock (seq), not created_at.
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
    // The race: a follow-up whose transaction began first gets the lock last. It begins now (its created_at is now),
    // a second follow-up begins later on another connection, takes the lock and stores 100 → 90; the advisory is then
    // cleared, and only then does the first take the lock, compare against that 90 and store 90 → 100.
    await db.transaction(async (beganFirst) => {
      await beganFirst.execute(sql`select 1`);
      await recordScoreChange(db, workspaceId, app.id, SCORE_CAUSE.dependencyCheck);
      await replaceAdvisories(db, {id: dependency.id, workspaceId}, ADVISORY_SOURCE.osv, []);
      await recordScoreChange(beganFirst, workspaceId, app.id, SCORE_CAUSE.hostingEdit);
    });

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
    const [written, writtenAfter] = rows.slice(-2);
    // created_at really came out inverted: the 100 written last has the earlier created_at.
    expect(writtenAfter.createdAt.getTime()).toBeLessThan(written.createdAt.getTime());
    // seq is the write order.
    expect([written.score, writtenAfter.score]).toEqual([90, 100]);
    expect(written.seq).toBeLessThan(writtenAfter.seq);
  }, 120_000);
});
