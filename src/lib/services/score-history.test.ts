import {beforeEach, describe, expect, it} from 'vitest';
import {ADVISORY_SEVERITY, ADVISORY_SOURCE, APP_KIND, AUDIT_ACTION, MATCH_STATUS, SCORE_CAUSE} from '@/lib/constants';
import {eq} from 'drizzle-orm';
import {appDependencies, scoreSnapshots} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {activitySummary} from '@/lib/ui/activity';
import type {AuditEvent} from '@/lib/ui/api-client';
import {createApp} from './apps';
import {addDependency} from './dependencies';
import {replaceAdvisories} from './dependency-advisories';
import {changeMatchStatus, listAuditEvents} from './notice-actions';
import {listNotices, syncAppNotices} from './notices';
import {createPerson} from './people';
import {recordScoreChange, recordWorkspaceScores, scoreHistory} from './score-history';

/** [33] Score history: every score change stored with its deductions, and explained by an audit event (check 24). */

const NOW = new Date('2026-11-28T09:00:00Z');
const LATER = new Date('2026-11-28T10:00:00Z');
const ACTOR = {name: 'API key "Test"', keyId: null};
const flaw = {id: 'GHSA-aaaa-bbbb-cccc', aliases: [], severity: ADVISORY_SEVERITY.critical, summary: 'Remote code execution'};

describe('score history', () => {
  let t: TestDb;
  let appId: string;
  let dependency: {id: string};

  beforeEach(async () => {
    t = await createTestDb();
    const owner = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    appId = (await createApp(t.db, t.workspaceId, {name: 'Portal', kind: APP_KIND.inHouse, ownerId: owner.id})).id;
    dependency = await addDependency(t.db, t.workspaceId, appId, {name: 'left-pad', currentVersion: '1.0.0'});
    // As if the registry and OSV had answered: a score of 100 to start from.
    await t.db.update(appDependencies).set({checkedAt: NOW, latestVersion: '1.0.0', checkError: null}).where(eq(appDependencies.id, dependency.id));
  });

  const events = async () => (await listAuditEvents(t.db, t.workspaceId, {appId})).filter((event) => event.action === AUDIT_ACTION.scoreChanged);
  const advisories = (list: (typeof flaw)[]) => replaceAdvisories(t.db, {id: dependency.id, workspaceId: t.workspaceId}, ADVISORY_SOURCE.osv, list);

  it('AC1/AC2: a change stores a snapshot (score, coverage, version, time, deductions as rows) and an audit event naming the cause and what came; no change stores nothing', async () => {
    expect(await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyEdit, NOW)).toBe(true);
    await advisories([flaw]);
    expect(await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyCheck, LATER)).toBe(true);
    expect(await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dailyCheck, LATER)).toBe(false);

    const history = await scoreHistory(t.db, t.workspaceId, appId);
    // The first row is the baseline taken just before the dependency was added (nothing to score yet).
    expect(history.map((row) => [row.score, row.cause, row.scoringVersion, row.coverage])).toEqual([
      [null, SCORE_CAUSE.timePassed, 'v1', {checked: 0, total: 0}],
      [100, SCORE_CAUSE.dependencyEdit, 'v1', {checked: 1, total: 1}],
      [90, SCORE_CAUSE.dependencyCheck, 'v1', {checked: 1, total: 1}],
    ]);
    expect(history[2].deductions).toEqual([{dimension: 'dependencies', label: 'Critical advisory in left-pad 1.0.0', detail: 'GHSA-aaaa-bbbb-cccc · Remote code execution', points: 10}]);
    const [latest] = await events();
    expect(latest).toMatchObject({fromValue: '100', toValue: '90', note: 'Dependency check: new: Critical advisory in left-pad 1.0.0 (−10)'});
    expect(await events()).toHaveLength(2);
  });

  it('AC3: handling the finding, then the finding going away, never erases its rationale from the history', async () => {
    await advisories([flaw]);
    await syncAppNotices(t.db, t.workspaceId, appId, NOW);
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyCheck, NOW);
    const [notice] = await listNotices(t.db, t.workspaceId, {appId});
    await changeMatchStatus(t.db, t.workspaceId, notice.matches[0].id, {status: MATCH_STATUS.handled, note: 'Upgraded in PR #12'}, ACTOR, NOW);
    // Handling a notice does not move the score: nothing new is stored.
    expect(await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dailyCheck, LATER)).toBe(false);

    await advisories([]);
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyCheck, LATER);
    const history = await scoreHistory(t.db, t.workspaceId, appId);
    // After the baseline taken before the dependency was added (nothing to score yet).
    expect(history.map((row) => row.score)).toEqual([null, 90, 100]);
    expect(history[1].deductions.map((row) => row.label)).toEqual(['Critical advisory in left-pad 1.0.0']);
    expect((await events())[0].note).toBe('Dependency check: gone: Critical advisory in left-pad 1.0.0 (+10)');
  });

  it('AC4: the Activity tab reads a score change with its reason', async () => {
    await advisories([flaw]);
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyCheck, NOW);
    const [event] = await events();
    expect(activitySummary(JSON.parse(JSON.stringify(event)) as AuditEvent)).toBe('Score of Portal: none → 90. Dependency check: new: Critical advisory in left-pad 1.0.0 (−10)');
  });

  it('[36] a score a new release computes differently is recorded at start-up as such, not blamed on the next check', async () => {
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyEdit, NOW);
    // As if the previous release's rules had scored the same facts 95.
    await t.db.update(scoreSnapshots).set({score: 95}).where(eq(scoreSnapshots.appId, appId));
    await recordWorkspaceScores(t.db, t.workspaceId, SCORE_CAUSE.startUp);
    await recordWorkspaceScores(t.db, t.workspaceId, SCORE_CAUSE.startUp);

    const [latest, ...older] = await events();
    expect(latest).toMatchObject({fromValue: '95', toValue: '100'});
    expect(latest.note).toMatch(/^Re-scored at start-up/);
    expect(older.every((event) => !event.note?.startsWith('Re-scored'))).toBe(true);
  });

  it('the follow-up after a write records the change with the write as its cause', async () => {
    await advisories([flaw]);
    await syncAppNotices(t.db, t.workspaceId, appId, NOW);
    const {syncAppNoticesSafely} = await import('./notices');
    await syncAppNoticesSafely(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyEdit, NOW);
    expect((await scoreHistory(t.db, t.workspaceId, appId)).map((row) => row.cause).at(-1)).toBe(SCORE_CAUSE.dependencyEdit);
  });

  it('[54] AC1/AC2: history and reasons follow write order under the lock, not created_at', async () => {
    expect(await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyEdit, NOW)).toBe(true);
    await advisories([flaw]);
    expect(await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyCheck, LATER)).toBe(true);
    await advisories([]);
    expect(await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.hostingEdit, LATER)).toBe(true);

    const rows = await t.db
      .select({id: scoreSnapshots.id, score: scoreSnapshots.score})
      .from(scoreSnapshots)
      .where(eq(scoreSnapshots.appId, appId))
      .orderBy(scoreSnapshots.createdAt);
    expect(rows.map((row) => row.score)).toEqual([null, 100, 90, 100]);
    // A waiter that began earlier can land with an earlier created_at than the snapshot it compared against.
    await t.db.update(scoreSnapshots).set({createdAt: new Date('2026-11-28T11:00:00Z')}).where(eq(scoreSnapshots.id, rows[2].id));
    await t.db.update(scoreSnapshots).set({createdAt: new Date('2026-11-28T08:00:00Z')}).where(eq(scoreSnapshots.id, rows[3].id));

    const history = await scoreHistory(t.db, t.workspaceId, appId);
    expect(history.map((row) => [row.score, row.cause])).toEqual([
      [null, SCORE_CAUSE.timePassed],
      [100, SCORE_CAUSE.dependencyEdit],
      [90, SCORE_CAUSE.dependencyCheck],
      [100, SCORE_CAUSE.hostingEdit],
    ]);
    expect(history[2].reason).toBe('Dependency check: new: Critical advisory in left-pad 1.0.0 (−10)');
    expect(history[3].reason).toBe('Hosting edited: gone: Critical advisory in left-pad 1.0.0 (+10)');

    // latestSnapshot must also use seq. Give the 90 the newest created_at of all, so created_at order would compare
    // against it and store the unchanged 100 again; seq compares against the 100 written last, so nothing is stored.
    await t.db.update(scoreSnapshots).set({createdAt: new Date('2099-01-01T00:00:00Z')}).where(eq(scoreSnapshots.id, rows[2].id));
    expect(await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dailyCheck, LATER)).toBe(false);
    expect((await scoreHistory(t.db, t.workspaceId, appId)).map((row) => row.score)).toEqual([null, 100, 90, 100]);
  });
});
