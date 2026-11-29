import {eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it} from 'vitest';
import {ADVISORY_SEVERITY, ADVISORY_SOURCE, APP_KIND, MATCH_STATUS, PORTFOLIO_CSV_COLUMNS, SCORE_CAUSE} from '@/lib/constants';
import {parseCsv} from '@/lib/csv';
import {appDependencies} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {archiveApp, createApp} from './apps';
import {addDependency} from './dependencies';
import {replaceAdvisories} from './dependency-advisories';
import {changeMatchStatus} from './notice-actions';
import {listNotices, syncAppNotices} from './notices';
import {loadDemoData} from './onboarding';
import {createPerson} from './people';
import {exportPortfolioCsv} from './portfolio-report';
import {recordScoreChange, scoreHistory} from './score-history';

/** [45] Score history with the reason for each change, and the portfolio report as CSV. Fictional data only. */

const NOW = new Date('2026-11-28T09:00:00Z');
const LATER = new Date('2026-11-28T10:00:00Z');
const ACTOR = {name: 'Morgan Admin', keyId: null};
const flaw = (id: string) => ({id, aliases: [], severity: ADVISORY_SEVERITY.critical, summary: 'Remote code execution'});

describe('[45] score history and portfolio report', () => {
  let t: TestDb;
  let ownerId: string;

  beforeEach(async () => {
    t = await createTestDb();
    ownerId = (await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'})).id;
  });

  /** An app with one checked dependency (a score of 100), and optionally critical advisories on it. */
  async function appWithDependency(name: string, advisoryIds: string[] = []) {
    const appId = (await createApp(t.db, t.workspaceId, {name, kind: APP_KIND.inHouse, ownerId})).id;
    const dependency = await addDependency(t.db, t.workspaceId, appId, {name: 'left-pad', currentVersion: '1.0.0'});
    await t.db.update(appDependencies).set({checkedAt: NOW, latestVersion: '1.0.0', checkError: null}).where(eq(appDependencies.id, dependency.id));
    await replaceAdvisories(t.db, {id: dependency.id, workspaceId: t.workspaceId}, ADVISORY_SOURCE.osv, advisoryIds.map(flaw));
    return {appId, dependency};
  }

  it('AC1: each stored score says why it changed from the one before; the first is the baseline', async () => {
    const {appId, dependency} = await appWithDependency('Customer Portal');
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyEdit, NOW);
    await replaceAdvisories(t.db, {id: dependency.id, workspaceId: t.workspaceId}, ADVISORY_SOURCE.osv, [flaw('GHSA-aaaa-bbbb-cccc')]);
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyCheck, LATER);
    const history = await scoreHistory(t.db, t.workspaceId, appId);
    expect(history.map((row) => [row.score, row.reason])).toEqual([
      [null, 'First score recorded'],
      [100, 'Dependencies edited: coverage 0 of 0 → 1 of 1'],
      [90, 'Dependency check: new: Critical advisory in left-pad 1.0.0 (−10)'],
    ]);
  });

  it('AC2: the portfolio report has one row per active application with score, status, coverage, scoring version and open notices', async () => {
    const portal = await appWithDependency('Customer Portal', ['GHSA-aaaa-bbbb-cccc', 'GHSA-dddd-eeee-ffff']);
    await syncAppNotices(t.db, t.workspaceId, portal.appId, NOW);
    const [first] = await listNotices(t.db, t.workspaceId, {appId: portal.appId});
    await changeMatchStatus(t.db, t.workspaceId, first.matches[0].id, {status: MATCH_STATUS.handled, note: 'Upgraded'}, ACTOR, NOW);
    await createApp(t.db, t.workspaceId, {name: 'Payroll', kind: APP_KIND.saas, ownerId});
    const gone = await createApp(t.db, t.workspaceId, {name: 'Old Intranet', kind: APP_KIND.inHouse, ownerId});
    await archiveApp(t.db, t.workspaceId, gone.id);

    const rows = parseCsv(await exportPortfolioCsv(t.db, t.workspaceId, '2026-11-28'));
    expect(rows[0]).toEqual([...PORTFOLIO_CSV_COLUMNS]);
    expect(rows.slice(1)).toEqual([
      ['Customer Portal', APP_KIND.inHouse, '', '80', 'attention', '1', '1', 'v1', '1'],
      ['Payroll', APP_KIND.saas, '', '', 'na', '0', '0', 'v1', '0'],
    ]);
  });

  it('AC2: a name that a spreadsheet would run as a formula is exported as text, and no person is named', async () => {
    await createApp(t.db, t.workspaceId, {name: '=HYPERLINK("http://example.test","x")', kind: APP_KIND.saas, ownerId});
    const csv = await exportPortfolioCsv(t.db, t.workspaceId);
    expect(csv).toContain(`"'=HYPERLINK(""http://example.test"",""x"")"`);
    expect(csv).not.toContain('Avery');
    expect(csv).not.toContain('avery@example.test');
  });

  it('the portfolio report is refused while the workspace holds demo data (D14), like the CSV export', async () => {
    const empty = await createTestDb();
    await loadDemoData(empty.db, empty.workspaceId);
    await expect(exportPortfolioCsv(empty.db, empty.workspaceId)).rejects.toThrow(/Demo data is fictional/);
  });
});
