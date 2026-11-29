import {eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it} from 'vitest';
import {ADVISORY_SEVERITY, ADVISORY_SOURCE, APP_KIND, AUDIT_ACTION, DEPENDENCY_CHECK_ERROR, SCORE_CAUSE, SCORING_VERSION} from '@/lib/constants';
import {appDependencies} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {archiveApp, createApp, unarchiveApp} from './apps';
import {addDependency} from './dependencies';
import {replaceAdvisories} from './dependency-advisories';
import {listAuditEvents} from './notice-actions';
import {createPerson} from './people';
import {recordScoreChange, recordWorkspaceScores, scoreHistory} from './score-history';
import {setScoringVersion} from './scoring-settings';

/** ADV45: adversarial review of [45] the reason on each score snapshot. Fictional data only. */

const at = (hour: number) => new Date(Date.UTC(2026, 10, 28, hour));
const ACTOR = {name: 'Morgan Admin', keyId: null};
const critical = (id: string) => ({id, aliases: [], severity: ADVISORY_SEVERITY.critical, summary: `Flaw ${id}`});

describe('ADV45 score history reasons', () => {
  let t: TestDb;
  let ownerId: string;

  beforeEach(async () => {
    t = await createTestDb();
    ownerId = (await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'})).id;
  });

  const newApp = async (name: string) => (await createApp(t.db, t.workspaceId, {name, kind: APP_KIND.inHouse, ownerId})).id;
  async function checkedDependency(appId: string, name: string) {
    const dependency = await addDependency(t.db, t.workspaceId, appId, {name, currentVersion: '1.0.0'});
    await t.db.update(appDependencies).set({checkedAt: at(1), latestVersion: '1.0.0', checkError: null}).where(eq(appDependencies.id, dependency.id));
    return dependency;
  }
  const osv = (dependencyId: string, list: ReturnType<typeof critical>[]) => replaceAdvisories(t.db, {id: dependencyId, workspaceId: t.workspaceId}, ADVISORY_SOURCE.osv, list);
  const scoreNotes = async (appId: string) =>
    (await listAuditEvents(t.db, t.workspaceId, {appId}))
      .filter((event) => event.action === AUDIT_ACTION.scoreChanged)
      .map((event) => ({at: new Date(event.occurredAt).toISOString(), note: event.note}))
      .reverse();

  it('ADV45-10: the first row of a new application does not claim that dates passed since a last reading it never had', async () => {
    const appId = await newApp('Portal');
    await checkedDependency(appId, 'left-pad');
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyEdit, at(2));
    const [first] = await scoreHistory(t.db, t.workspaceId, appId);
    // docs/api.md: 'The first is the baseline ("First score recorded")'.
    expect(first.reason).not.toMatch(/since the last reading/);
  });

  it('ADV45-11: every reason is the audit note for the same change (plus coverage or scoring moving), across status-only, coverage-only, same-label and scoring-switch changes', async () => {
    const appId = await newApp('Portal');
    const leftPad = await checkedDependency(appId, 'left-pad');
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyEdit, at(2));
    // Status only: the source goes down while the app is healthy, the score stays.
    await t.db.update(appDependencies).set({checkError: DEPENDENCY_CHECK_ERROR.unavailable}).where(eq(appDependencies.id, leftPad.id));
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dailyCheck, at(3));
    await t.db.update(appDependencies).set({checkError: null}).where(eq(appDependencies.id, leftPad.id));
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyCheck, at(4));
    // Two advisories with the same label on one package, then one of them goes.
    await osv(leftPad.id, [critical('GHSA-aaaa-0001-xxxx'), critical('GHSA-bbbb-0002-yyyy')]);
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyCheck, at(5));
    await osv(leftPad.id, [critical('GHSA-aaaa-0001-xxxx')]);
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyCheck, at(6));
    // Coverage only: a second dependency nobody has checked yet.
    await addDependency(t.db, t.workspaceId, appId, {name: 'right-pad', currentVersion: '1.0.0'});
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyEdit, at(7));
    // A scoring switch, with deductions.
    await setScoringVersion(t.db, t.workspaceId, {version: SCORING_VERSION.v2, note: 'Approved by the board'}, ACTOR);
    await recordWorkspaceScores(t.db, t.workspaceId, SCORE_CAUSE.scoringChange);

    const history = await scoreHistory(t.db, t.workspaceId, appId);
    const notes = await scoreNotes(appId);
    const disagreements = history.slice(1).flatMap((row) => {
      const note = notes.find((event) => event.at === row.computedAt.toISOString())?.note;
      return note && !row.reason.startsWith(note) ? [`${row.computedAt.toISOString()}: reason "${row.reason}" vs note "${note}"`] : [];
    });
    expect(disagreements).toEqual([]);
    const reasons = history.map((row) => row.reason);
    expect(reasons.find((reason) => reason.startsWith('Daily check')), 'status-only change names the status').toMatch(/status healthy → stale/);
    expect(reasons.some((reason) => /coverage 1 of 1 → 1 of 2/.test(reason)), 'coverage-only change names the coverage').toBe(true);
    expect(reasons.at(-1), 'scoring switch names the versions').toMatch(/^Scoring version switched: .*scoring v1 → v2/);
  });

  it('ADV45-12: when five findings arrive at once, the reason accounts for the whole drop it explains (100 → 50)', async () => {
    const appId = await newApp('Portal');
    const dependency = await checkedDependency(appId, 'left-pad');
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyEdit, at(2));
    await osv(dependency.id, ['GHSA-0001', 'GHSA-0002', 'GHSA-0003', 'GHSA-0004', 'GHSA-0005'].map((id) => critical(`${id}-aaaa-bbbb`)));
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyCheck, at(3));
    const [before, after] = (await scoreHistory(t.db, t.workspaceId, appId)).slice(-2);
    const named = [...after.reason.matchAll(/\(−(\d+)\)/g)].reduce((total, match) => total + Number(match[1]), 0);
    expect({score: [before.score, after.score], reason: after.reason}).toMatchObject({score: [100, 50]});
    // Either every point is named, or the reason says that more came than it lists.
    expect(named === (before.score ?? 0) - (after.score ?? 0) || /more/.test(after.reason), `reason "${after.reason}" names ${named} of 50 points`).toBe(true);
  });

  it('ADV45-13: two readings stored in one transaction at the same moment are explained in the order they were stored', async () => {
    const appId = await newApp('Portal');
    const dependency = await checkedDependency(appId, 'left-pad');
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyEdit, at(2));
    const same = at(3);
    await t.db.transaction(async (tx) => {
      await replaceAdvisories(tx, {id: dependency.id, workspaceId: t.workspaceId}, ADVISORY_SOURCE.osv, [critical('GHSA-aaaa-0001-xxxx')]);
      await recordScoreChange(tx, t.workspaceId, appId, SCORE_CAUSE.dependencyCheck, same);
      await replaceAdvisories(tx, {id: dependency.id, workspaceId: t.workspaceId}, ADVISORY_SOURCE.osv, [critical('GHSA-aaaa-0001-xxxx'), critical('GHSA-bbbb-0002-yyyy')]);
      await recordScoreChange(tx, t.workspaceId, appId, SCORE_CAUSE.hostingEdit, same);
    });
    const history = await scoreHistory(t.db, t.workspaceId, appId);
    expect(history.slice(-2).map((row) => [row.score, row.reason])).toEqual([
      [90, 'Dependency check: new: Critical advisory in left-pad 1.0.0 (−10)'],
      [80, 'Hosting edited: new: Critical advisory in left-pad 1.0.0 (−10)'],
    ]);
  });

  it('ADV45-14: an archived application keeps its reasons, and after unarchiving the next change is explained against the last stored reading', async () => {
    const appId = await newApp('Portal');
    const dependency = await checkedDependency(appId, 'left-pad');
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyEdit, at(2));
    await archiveApp(t.db, t.workspaceId, appId);
    await osv(dependency.id, [critical('GHSA-aaaa-0001-xxxx')]);
    expect(await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyCheck, at(3))).toBe(false);
    expect((await scoreHistory(t.db, t.workspaceId, appId)).map((row) => row.reason)).toHaveLength(2);
    await unarchiveApp(t.db, t.workspaceId, appId);
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyCheck, at(4));
    const last = (await scoreHistory(t.db, t.workspaceId, appId)).at(-1);
    expect(last?.reason).toMatch(/new: Critical advisory in left-pad 1\.0\.0 \(−10\)/);
  });

  it('ADV45-15: the score-change audit notes are the same as before [45] for status and same-label changes; a scoring switch that moves no score is no longer news (ADV45-16)', async () => {
    const appId = await newApp('Portal');
    const leftPad = await checkedDependency(appId, 'left-pad');
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyEdit, at(2));
    await t.db.update(appDependencies).set({checkError: DEPENDENCY_CHECK_ERROR.unavailable}).where(eq(appDependencies.id, leftPad.id));
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dailyCheck, at(3));
    await t.db.update(appDependencies).set({checkError: null}).where(eq(appDependencies.id, leftPad.id));
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyCheck, at(4));
    await osv(leftPad.id, [critical('GHSA-aaaa-0001-xxxx'), critical('GHSA-bbbb-0002-yyyy')]);
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyCheck, at(5));
    await osv(leftPad.id, [critical('GHSA-aaaa-0001-xxxx')]);
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyCheck, at(6));
    await osv(leftPad.id, ['GHSA-0001', 'GHSA-0002', 'GHSA-0003', 'GHSA-0004', 'GHSA-0005'].map((id) => critical(`${id}-aaaa-bbbb`)));
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyCheck, at(7));
    await setScoringVersion(t.db, t.workspaceId, {version: SCORING_VERSION.v2, note: 'Approved by the board'}, ACTOR);
    await recordWorkspaceScores(t.db, t.workspaceId, SCORE_CAUSE.scoringChange);
    const notes = (await scoreNotes(appId)).map((event) => event.note);
    // Printed so the same run on 0b216d7 (before [45]) can be compared line by line.
    console.log(`ADV45-15 notes:\n${notes.join('\n')}`);
    expect(notes.slice(0, 3)).toEqual(['Dependencies edited', 'Daily check: status healthy → stale', 'Dependency check: status stale → healthy']);
    // Before [45], the switch below added a seventh note that listed the unchanged advisories as new and gone.
    expect(notes).toHaveLength(6);
  });

  it('ADV45-16: a scoring switch that re-weighs the same findings does not list each one as both new and gone', async () => {
    const appId = await newApp('Portal');
    const leftPad = await checkedDependency(appId, 'left-pad');
    await osv(leftPad.id, [critical('GHSA-aaaa-0001-xxxx')]);
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyCheck, at(2));
    await setScoringVersion(t.db, t.workspaceId, {version: SCORING_VERSION.v2, note: 'Approved by the board'}, ACTOR);
    await recordWorkspaceScores(t.db, t.workspaceId, SCORE_CAUSE.scoringChange);
    const [note] = (await scoreNotes(appId)).map((event) => event.note).reverse();
    const history = await scoreHistory(t.db, t.workspaceId, appId);
    console.log(`ADV45-16 note: ${note}\nADV45-16 reason: ${history.at(-1)?.reason}`);
    // One advisory, the same before and after the switch: it neither came nor went.
    expect(note ?? '', 'audit note').not.toMatch(/new: .*GHSA-aaaa-0001-xxxx.*gone: .*GHSA-aaaa-0001-xxxx/);
  });
});
