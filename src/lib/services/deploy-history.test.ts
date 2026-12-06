import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, CHANGE_KIND, DEPLOY_HISTORY_PAGE_DEFAULT, NOTICE_CATEGORY, NOTICE_SEVERITY, SYNC_SOURCE} from '@/lib/constants';
import {newId} from '@/lib/db/ids';
import {appDependencies, deployReports} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {changesSummary, differenceWords, differencesLine, lastDeployedLine} from '@/lib/ui/deploys';
import {SYSTEM_ACTOR} from './actor';
import {archiveApp, createApp} from './apps';
import {recordFacts} from './change-log';
import {getLastDeployed, listDeployReports, type LastDeployedSummary} from './deploy-history';
import {checkDeployedVersions, receiveDeployReport} from './deploy-reports';
import {enterNotice} from './entered-notices';
import {createPerson} from './people';
import {fakeRegistry} from './test/fake-registry';

/** [128] Deploys: an application's deploy history, what each deploy changed, and when each environment was last deployed. Fictional data only. */

const npm = (name: string, version: string) => ({ecosystem: 'npm', name, version});
const report = (buildId: string, packages: unknown[], environment = 'production') => ({buildId, environment, commit: '9f2c4e1a7b3d5e6f', packages});
const at = (iso: string) => ({now: new Date(iso)});

describe('[128] deploy history', () => {
  let t: TestDb;
  let appId: string;
  let ownerId: string;

  beforeEach(async () => {
    t = await createTestDb();
    ownerId = (await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'})).id;
    appId = (await createApp(t.db, t.workspaceId, {name: 'Harbour Bookings', kind: APP_KIND.inHouse, ownerId})).id;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** `count` reports of the app received a minute apart from 1 Dec 2026, straight into the table (paging needs many). */
  const manyReports = async (forApp: string, count: number, environment = 'uat') => {
    const rows = Array.from({length: count}, (_, index) => ({
      id: newId(),
      workspaceId: t.workspaceId,
      appId: forApp,
      buildId: `b${String(index).padStart(3, '0')}`,
      environment,
      commitSha: 'c0ffee1234567',
      packageCount: 1,
      receivedAt: new Date(Date.UTC(2026, 11, 1, 9, index)),
    }));
    await t.db.insert(deployReports).values(rows);
    return rows;
  };

  it('AC1: the deploy reports are listed newest first with when, environment, build, component and commit, each with what it changed; one that changed nothing is listed and says "No package changes"', async () => {
    await receiveDeployReport(t.db, t.workspaceId, appId, report('411', [npm('express', '4.21.2'), npm('pg', '8.13.1')]), at('2026-12-01T10:00:00Z'));
    await receiveDeployReport(t.db, t.workspaceId, appId, {...report('412', [npm('express', '5.0.0'), npm('pg', '8.13.1'), npm('zod', '3.23.8')]), component: 'web'}, at('2026-12-02T10:00:00Z'));
    await receiveDeployReport(t.db, t.workspaceId, appId, {...report('413', [npm('express', '5.0.0'), npm('pg', '8.13.1'), npm('zod', '3.23.8')]), component: 'web'}, at('2026-12-03T10:00:00Z'));

    const {reports} = await listDeployReports(t.db, t.workspaceId, appId);
    expect(reports.map((row) => row.buildId)).toEqual(['413', '412', '411']);
    expect(reports[0]).toMatchObject({
      appId,
      environment: 'production',
      component: 'web',
      commit: '9f2c4e1a7b3d5e6f',
      packageCount: 3,
      receivedAt: new Date('2026-12-03T10:00:00Z'),
      changes: {added: 0, removed: 0, changed: 0, noticesResolved: 0},
      facts: [],
      differencesFromProduction: {count: 0, packages: []},
    });
    expect(changesSummary(reports[0].changes)).toBe('No package changes');
    expect(reports[1].changes).toEqual({added: 1, removed: 0, changed: 1, noticesResolved: 0});
    expect(changesSummary(reports[1].changes)).toBe('1 added · 1 changed');
    expect(changesSummary(reports[2].changes)).toBe('2 added');
  }, 60_000);

  it('AC2: each deploy shows its changes from its own facts: each package added with its version, removed, or moved from → to, and each notice it resolved', async () => {
    const GHSA = 'GHSA-4r6h-8v6p-xvw6';
    vi.stubGlobal('fetch', fakeRegistry({latest: {xlsx: '0.20.4'}, advisories: {'xlsx@0.20.3': [{id: GHSA, severity: 'CRITICAL'}]}}).fetch);
    const first = await receiveDeployReport(t.db, t.workspaceId, appId, report('411', [npm('moment', '2.29.4'), npm('xlsx', '0.20.3')]), at('2026-12-04T10:00:00Z'));
    await checkDeployedVersions(t.db, t.workspaceId, first.report.id);
    const second = await receiveDeployReport(t.db, t.workspaceId, appId, report('412', [npm('twilio', '5.3.0'), npm('xlsx', '0.20.4')]), at('2026-12-05T08:00:00Z'));
    await checkDeployedVersions(t.db, t.workspaceId, second.report.id);

    const [latest, earlier] = (await listDeployReports(t.db, t.workspaceId, appId)).reports;
    expect(latest.changes).toEqual({added: 1, removed: 1, changed: 1, noticesResolved: 1});
    expect(latest.facts.map(({kind, subject, fromValue, toValue}) => ({kind, subject, fromValue, toValue}))).toEqual([
      {kind: CHANGE_KIND.noticeResolved, subject: 'xlsx', fromValue: '0.20.3', toValue: '0.20.4'},
      {kind: CHANGE_KIND.packageAdded, subject: 'twilio', fromValue: null, toValue: '5.3.0'},
      {kind: CHANGE_KIND.packageChanged, subject: 'xlsx', fromValue: '0.20.3', toValue: '0.20.4'},
      {kind: CHANGE_KIND.packageRemoved, subject: 'moment', fromValue: '2.29.4', toValue: null},
    ]);
    expect(latest.facts[0].notice).toMatchObject({externalId: GHSA, severity: NOTICE_SEVERITY.critical});
    expect(latest.facts.slice(1).map((fact) => fact.notice)).toEqual([null, null, null]);
    expect(earlier.facts.map((fact) => `${fact.kind} ${fact.subject} ${fact.toValue}`)).toEqual(['package_added moment 2.29.4', 'package_added xlsx 0.20.3']);
  }, 60_000);

  it('AC3: "Last deployed" is the latest report of each environment, production first, then the most recently deployed; past the cap it says how many more, so a recent uat is never hidden behind older previews; an app with no report has none, never a made-up value', async () => {
    await receiveDeployReport(t.db, t.workspaceId, appId, report('500', [npm('express', '4.21.2')]), at('2026-12-01T10:00:00Z'));
    await receiveDeployReport(t.db, t.workspaceId, appId, report('501', [npm('express', '4.21.2')], 'dev'), at('2026-12-05T10:00:00Z'));
    await receiveDeployReport(t.db, t.workspaceId, appId, report('502', [npm('express', '4.21.2')]), at('2026-12-03T10:00:00Z'));
    await receiveDeployReport(t.db, t.workspaceId, appId, report('503', [npm('express', '4.21.2')], 'uat'), at('2026-12-04T10:00:00Z'));
    // Five preview environments, each deployed before all of those.
    await t.db.insert(deployReports).values(
      [1, 2, 3, 4, 5].map((n) => ({id: newId(), workspaceId: t.workspaceId, appId, buildId: `p${n}`, environment: `preview-${n}`, commitSha: 'c0ffee1234567', packageCount: 1, receivedAt: new Date(Date.UTC(2026, 11, 1, n))})),
    );

    const last = await getLastDeployed(t.db, t.workspaceId, appId);
    expect(last).toEqual({
      lastDeployed: [
        {environment: 'production', receivedAt: new Date('2026-12-03T10:00:00Z')},
        {environment: 'dev', receivedAt: new Date('2026-12-05T10:00:00Z')},
        {environment: 'uat', receivedAt: new Date('2026-12-04T10:00:00Z')},
        {environment: 'preview-5', receivedAt: new Date('2026-12-01T05:00:00Z')},
      ],
      moreEnvironments: 4,
    });
    const now = new Date('2026-12-06T10:00:00Z');
    const asJson = (summary: LastDeployedSummary) => ({...summary, lastDeployed: summary.lastDeployed.map((row) => ({environment: row.environment, receivedAt: row.receivedAt.toISOString()}))});
    expect(lastDeployedLine(asJson(last), now)).toBe('Last deployed: production 3 days ago · dev yesterday · uat 2 days ago · preview-5 5 days ago and 4 more');

    const quiet = (await createApp(t.db, t.workspaceId, {name: 'Staff Directory', kind: APP_KIND.inHouse, ownerId})).id;
    const none = await getLastDeployed(t.db, t.workspaceId, quiet);
    expect(none).toEqual({lastDeployed: [], moreEnvironments: 0});
    expect(await listDeployReports(t.db, t.workspaceId, quiet)).toEqual({reports: [], nextCursor: null});
    expect(lastDeployedLine(asJson(none), now)).toBe('Last deployed: none reported');
  }, 60_000);

  it('AC5: long histories stay fast: the latest 20 by default with a cursor for older ones, and a page costs the same few queries for 3 reports as for 25', async () => {
    const queriesFor = async (forApp: string) => {
      const spy = vi.spyOn(t.client, 'query');
      const page = await listDeployReports(t.db, t.workspaceId, forApp);
      const calls = spy.mock.calls.length;
      spy.mockRestore();
      return {page, calls};
    };
    const longer = (await createApp(t.db, t.workspaceId, {name: 'Payroll Bridge', kind: APP_KIND.inHouse, ownerId})).id;
    await manyReports(appId, 3);
    const rows = await manyReports(longer, 25, 'production');
    for (const row of rows) {
      await recordFacts(t.db, t.workspaceId, [{appId: longer, source: SYNC_SOURCE.deployReport, kind: CHANGE_KIND.packageAdded, subject: `pkg-${row.buildId}`, toValue: '1.0.0', buildId: row.buildId, deployReportId: row.id, occurredAt: row.receivedAt}]);
    }

    const short = await queriesFor(appId);
    const long = await queriesFor(longer);
    expect(short.page.reports).toHaveLength(3);
    expect(long.page.reports).toHaveLength(DEPLOY_HISTORY_PAGE_DEFAULT);
    expect(long.page.reports.every((row) => row.facts.length === 1)).toBe(true);
    expect(long.page.nextCursor).toBe(long.page.reports.at(-1)?.id);
    expect(long.calls).toBe(short.calls);
    expect(long.calls).toBeLessThanOrEqual(5);
  }, 60_000);

  it('edge: a deploy to another environment changes nothing: it says "No package changes" and, apart from that, how it differs from production: what it runs instead, what production lacks, and what production also has', async () => {
    await receiveDeployReport(t.db, t.workspaceId, appId, report('600', [npm('express', '4.21.2'), npm('moment', '2.29.4')]), at('2026-12-01T10:00:00Z'));
    await receiveDeployReport(t.db, t.workspaceId, appId, report('601', [npm('express', '5.0.0'), npm('zod', '3.23.8')], 'staging'), at('2026-12-02T10:00:00Z'));

    const [staging] = (await listDeployReports(t.db, t.workspaceId, appId)).reports;
    expect(staging).toMatchObject({buildId: '601', environment: 'staging', changes: {added: 0, removed: 0, changed: 0, noticesResolved: 0}, facts: []});
    expect(changesSummary(staging.changes)).toBe('No package changes');
    expect(differencesLine(staging.differencesFromProduction.count)).toBe('Differs from production in 3 packages');
    expect(staging.differencesFromProduction.packages.map(differenceWords)).toEqual([
      {lead: 'not in production:', code: 'zod 3.23.8', tail: null},
      {lead: 'runs', code: 'express 5.0.0', tail: '· production 4.21.2'},
      {lead: 'production also has:', code: 'moment 2.29.4', tail: null},
    ]);
    const running = await t.db.select({name: appDependencies.name, version: appDependencies.currentVersion}).from(appDependencies).where(eq(appDependencies.appId, appId)).orderBy(appDependencies.name);
    expect(running).toEqual([
      {name: 'express', version: '4.21.2'},
      {name: 'moment', version: '2.29.4'},
    ]);
  }, 60_000);

  it('edge: a report that only resolved notices says so, beside "No package changes"', async () => {
    const [row] = await manyReports(appId, 1, 'production');
    const noticeId = await enterNotice(
      t.db,
      t.workspaceId,
      {category: NOTICE_CATEGORY.pricing, severity: NOTICE_SEVERITY.high, title: 'Per-seat price rises 8% at renewal', summary: 'The supplier wrote that the price rises.', sourceUrl: 'https://supplier.example/pricing-2027', appIds: [appId]},
      SYSTEM_ACTOR,
    );
    await recordFacts(t.db, t.workspaceId, [{appId, source: SYNC_SOURCE.deployReport, kind: CHANGE_KIND.noticeResolved, subject: 'xlsx', fromValue: '0.20.3', toValue: '0.20.4', buildId: row.buildId, deployReportId: row.id, noticeId, occurredAt: row.receivedAt}]);

    const [listed] = (await listDeployReports(t.db, t.workspaceId, appId)).reports;
    expect(listed.changes).toEqual({added: 0, removed: 0, changed: 0, noticesResolved: 1});
    expect(changesSummary(listed.changes)).toBe('No package changes · 1 notice resolved');
    expect(listed.facts[0].notice).toMatchObject({id: noticeId, title: 'Per-seat price rises 8% at renewal'});
  }, 60_000);

  it('edge: an archived application keeps its deploy history and its last deployed', async () => {
    await receiveDeployReport(t.db, t.workspaceId, appId, report('700', [npm('express', '4.21.2')]), at('2026-12-01T10:00:00Z'));
    await archiveApp(t.db, t.workspaceId, appId);

    const page = await listDeployReports(t.db, t.workspaceId, appId);
    expect(page.reports.map((row) => row.buildId)).toEqual(['700']);
    expect(await getLastDeployed(t.db, t.workspaceId, appId)).toEqual({lastDeployed: [{environment: 'production', receivedAt: new Date('2026-12-01T10:00:00Z')}], moreEnvironments: 0});
  }, 60_000);

  it('edge: paging past the first page lists every report once, in order, even two received in the same millisecond; a cursor of another app or a page over 100 is refused', async () => {
    const rows = await manyReports(appId, 23);
    // Two reports received at the same moment: the id breaks the tie, so neither is skipped nor listed twice.
    await t.db.update(deployReports).set({receivedAt: rows[3].receivedAt}).where(eq(deployReports.id, rows[4].id));

    const first = await listDeployReports(t.db, t.workspaceId, appId);
    const second = await listDeployReports(t.db, t.workspaceId, appId, {before: first.nextCursor});
    expect(first.reports).toHaveLength(20);
    expect(second.reports).toHaveLength(3);
    expect(second.nextCursor).toBeNull();
    const ids = [...first.reports, ...second.reports].map((row) => row.id);
    expect(new Set(ids).size).toBe(23);
    const times = rows.map((row, index) => (index === 4 ? rows[3] : row).receivedAt.getTime());
    expect([...first.reports, ...second.reports].map((row) => row.receivedAt.getTime())).toEqual(times.sort((a, b) => b - a));
    expect((await listDeployReports(t.db, t.workspaceId, appId, {limit: '5', before: second.reports[0].id})).reports.map((row) => row.id)).toEqual(ids.slice(21));

    const other = (await createApp(t.db, t.workspaceId, {name: 'Payroll Bridge', kind: APP_KIND.inHouse, ownerId})).id;
    const [foreign] = await manyReports(other, 1);
    await expect(listDeployReports(t.db, t.workspaceId, appId, {before: foreign.id})).rejects.toThrow(/before must be/);
    await expect(listDeployReports(t.db, t.workspaceId, appId, {limit: '101'})).rejects.toThrow(/limit must be a whole number from 1 to 100/);
    await expect(listDeployReports(t.db, t.workspaceId, appId, {limit: '0'})).rejects.toThrow(/limit/);
    expect((await listDeployReports(t.db, t.workspaceId, appId, {limit: '100'})).reports).toHaveLength(23);
  }, 60_000);
});
