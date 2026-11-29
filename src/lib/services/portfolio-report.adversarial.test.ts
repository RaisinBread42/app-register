import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {ADVISORY_SEVERITY, ADVISORY_SOURCE, APP_KIND, MATCH_STATUS, PORTFOLIO_CSV_COLUMN, PORTFOLIO_CSV_COLUMNS} from '@/lib/constants';
import {parseCsv, unescapeFormula} from '@/lib/csv';
import {appDependencies, apps} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import type {Notice} from '@/lib/ui/api-client';
import {openBySeverity} from '@/lib/ui/governance';
import {DEFAULT_INBOX_VIEW, inboxRows} from '@/lib/ui/notice-inbox';
import {archiveApp, createApp} from './apps';
import {addDependency} from './dependencies';
import {replaceAdvisories} from './dependency-advisories';
import {changeMatchStatus} from './notice-actions';
import {listNotices, syncAppNotices} from './notices';
import {createPerson} from './people';
import {exportPortfolioCsv} from './portfolio-report';

/** ADV45: adversarial review of [45] portfolio report (service). Fictional data only. */

const SNOOZED_ON = new Date('2026-11-20T09:00:00Z');
const ACTOR = {name: 'Morgan Admin', keyId: null};
const flaw = (id: string) => ({id, aliases: [], severity: ADVISORY_SEVERITY.critical, summary: 'Remote code execution'});
const column = (name: string) => PORTFOLIO_CSV_COLUMNS.indexOf(name as (typeof PORTFOLIO_CSV_COLUMNS)[number]);

describe('ADV45 portfolio report (service)', () => {
  let t: TestDb;
  let ownerId: string;

  beforeEach(async () => {
    t = await createTestDb();
    ownerId = (await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'})).id;
  });
  afterEach(() => vi.useRealTimers());

  async function appWithAdvisories(name: string, advisoryIds: string[]) {
    const appId = (await createApp(t.db, t.workspaceId, {name, kind: APP_KIND.inHouse, ownerId})).id;
    const dependency = await addDependency(t.db, t.workspaceId, appId, {name: 'left-pad', currentVersion: '1.0.0'});
    await t.db.update(appDependencies).set({checkedAt: SNOOZED_ON, latestVersion: '1.0.0', checkError: null}).where(eq(appDependencies.id, dependency.id));
    await replaceAdvisories(t.db, {id: dependency.id, workspaceId: t.workspaceId}, ADVISORY_SOURCE.osv, advisoryIds.map(flaw));
    await syncAppNotices(t.db, t.workspaceId, appId, SNOOZED_ON);
    return {appId, dependency};
  }

  /** What the Notices inbox (default view: open) and the Governance board count, from the API's JSON shape. */
  async function inboxAndBoard(today: string) {
    const notices = JSON.parse(JSON.stringify(await listNotices(t.db, t.workspaceId))) as Notice[];
    return {
      inbox: inboxRows(notices, DEFAULT_INBOX_VIEW, today).length,
      board: openBySeverity(notices, today).reduce((total, row) => total + row.open.count, 0),
    };
  }

  const openNoticesIn = (csv: string, appName: string) =>
    parseCsv(csv).find((row) => row[column(PORTFOLIO_CSV_COLUMN.name)] === appName)?.[column(PORTFOLIO_CSV_COLUMN.openNotices)];

  it('ADV45-1: a snooze whose date has come counts as open in the report, as the Notices inbox and the Governance board count it', async () => {
    const portal = await appWithAdvisories('Customer Portal', ['GHSA-aaaa-bbbb-cccc']);
    const [notice] = await listNotices(t.db, t.workspaceId, {appId: portal.appId});
    // Snoozed on 20 November until 25 November.
    await changeMatchStatus(t.db, t.workspaceId, notice.matches[0].id, {status: MATCH_STATUS.snoozed, note: 'Waiting for the vendor', snoozedUntil: '2026-11-25'}, ACTOR, SNOOZED_ON, '2026-11-20');
    // 26 November, before the daily job has ended the snooze: the inbox already reads it as new.
    vi.useFakeTimers({toFake: ['Date'], now: new Date('2026-11-26T08:00:00Z')});
    const today = '2026-11-26';
    const counted = await inboxAndBoard(today);
    const report = openNoticesIn(await exportPortfolioCsv(t.db, t.workspaceId, today), 'Customer Portal');
    expect({inbox: counted.inbox, board: counted.board}, 'the inbox and board count it open').toEqual({inbox: 1, board: 1});
    expect(report, 'open_notices, "as the Notices inbox counts them" (portfolio-report.ts doc comment)').toBe(String(counted.inbox));
  });

  it('ADV45-2: handled, snoozed ahead, resolved upstream and archived matches are not open; two open on one app count two, as in the inbox', async () => {
    const twice = await appWithAdvisories('Billing', ['GHSA-aaaa-0001-xxxx', 'GHSA-bbbb-0002-yyyy']);
    const handled = await appWithAdvisories('Handled App', ['GHSA-cccc-0003-zzzz']);
    const snoozed = await appWithAdvisories('Snoozed App', ['GHSA-dddd-0004-wwww']);
    const resolved = await appWithAdvisories('Resolved App', ['GHSA-eeee-0005-vvvv']);
    const archived = await appWithAdvisories('Archived App', ['GHSA-ffff-0006-uuuu']);
    const matchOf = async (appId: string) => (await listNotices(t.db, t.workspaceId, {appId}))[0].matches.find((match) => match.app.id === appId)!.id;
    await changeMatchStatus(t.db, t.workspaceId, await matchOf(handled.appId), {status: MATCH_STATUS.handled, note: 'Upgraded'}, ACTOR, SNOOZED_ON, '2026-11-20');
    await changeMatchStatus(t.db, t.workspaceId, await matchOf(snoozed.appId), {status: MATCH_STATUS.snoozed, note: 'Later', snoozedUntil: '2099-01-01'}, ACTOR, SNOOZED_ON, '2026-11-20');
    await replaceAdvisories(t.db, {id: resolved.dependency.id, workspaceId: t.workspaceId}, ADVISORY_SOURCE.osv, []);
    await syncAppNotices(t.db, t.workspaceId, resolved.appId, SNOOZED_ON);
    await archiveApp(t.db, t.workspaceId, archived.appId);

    const today = '2026-11-20';
    vi.useFakeTimers({toFake: ['Date'], now: new Date('2026-11-20T10:00:00Z')});
    const csv = await exportPortfolioCsv(t.db, t.workspaceId, today);
    const counted = await inboxAndBoard(today);
    const rows = parseCsv(csv).slice(1);
    expect(rows.map((row) => [row[0], row[column(PORTFOLIO_CSV_COLUMN.openNotices)]])).toEqual([
      ['Billing', '2'],
      ['Handled App', '0'],
      ['Resolved App', '0'],
      ['Snoozed App', '0'],
    ]);
    expect(rows.reduce((total, row) => total + Number(row[column(PORTFOLIO_CSV_COLUMN.openNotices)]), 0)).toBe(counted.inbox);
    expect(twice.appId).toBeTruthy();
  });

  it('ADV45-3: no cell a spreadsheet would run as a formula, whatever the name starts with; quotes, line breaks and unicode come back as stored', async () => {
    const names = [
      '+cmd|" /C calc"!A0',
      '-2+3',
      '@SUM(1,1)',
      '\t=1+1',
      '\r=1+1',
      "'=already escaped",
      'Quote "inside", comma',
      'Line\nbreak\r\n=SUM(A1)',
      '‮exe.gnp',
      'Zoë Ünïcødé 漢字 🚀',
      '=1+1',
    ];
    for (const [index, name] of names.entries()) {
      const {id} = await createApp(t.db, t.workspaceId, {name: `Placeholder ${index}`, kind: APP_KIND.saas, ownerId});
      // Stored as is (an import or an old row could hold any of these), so the exporter alone is under test.
      await t.db.update(apps).set({name}).where(eq(apps.id, id));
    }
    const rows = parseCsv(await exportPortfolioCsv(t.db, t.workspaceId)).slice(1);
    expect(rows.length, 'one row per application, whatever the names hold').toBe(names.length);
    const formulaStart = /^[=+\-@\t\r]/;
    expect(rows.flat().filter((cell) => formulaStart.test(cell)), 'no cell starts like a formula').toEqual([]);
    expect(rows.map((row) => unescapeFormula(row[0])).sort()).toEqual([...names].sort());
  });
});
