import {eq, isNull, and} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, CHANGE_KIND} from '@/lib/constants';
import {appNoticeMatches, changeLogEntries} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApp} from './apps';
import {checkAfterWrite} from './dependency-health';
import {checkDeployedVersions, receiveDeployReport} from './deploy-reports';
import {applyIndirectPackages, listIndirectPackages} from './indirect-packages';
import {createPerson} from './people';
import {fakeRegistry} from './test/fake-registry';

/** [154] A production report replaces the repository-read versions of the packages it lists, end to end. Fictional data only. */

const NOW = new Date('2026-12-04T10:00:00Z');
const npm = (name: string, version: string) => ({ecosystem: 'npm', name, version});
const indirect = (name: string, version: string, via = ['express']) => ({...npm(name, version), via, viaCount: via.length});
const prod = (buildId: string, indirectPackages: unknown[], component = 'main') => ({buildId, environment: 'production', component, commit: '9f2c4e1', packages: [npm('express', '4.21.2')], indirectPackages});

describe('[154] a production report and repository-read indirect packages', () => {
  let t: TestDb;
  let appId: string;

  beforeEach(async () => {
    t = await createTestDb();
    const avery = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    appId = (await createApp(t.db, t.workspaceId, {name: 'Harbour Bookings', kind: APP_KIND.inHouse, ownerId: avery.id})).id;
    vi.stubGlobal(
      'fetch',
      fakeRegistry({
        latest: {express: '4.21.2'},
        advisories: {
          'cross-spawn@7.0.6': [{id: 'GHSA-cspn-1111-aaaa', severity: 'HIGH', summary: 'ReDoS in cross-spawn'}],
          'ws@8.21.0': [{id: 'GHSA-wsws-2222-bbbb', severity: 'HIGH', summary: 'DoS in ws'}],
          'ws@8.21.3': [{id: 'GHSA-wsws-2222-bbbb', severity: 'HIGH', summary: 'DoS in ws'}],
          'bull-only@1.0.0': [{id: 'GHSA-bull-3333-cccc', severity: 'CRITICAL', summary: 'RCE in bull-only'}],
        },
      }).fetch,
    );
  });

  afterEach(() => vi.unstubAllGlobals());

  const openMatches = async () =>
    (await t.db.select({component: appNoticeMatches.component, version: appNoticeMatches.version}).from(appNoticeMatches).where(and(eq(appNoticeMatches.appId, appId), isNull(appNoticeMatches.resolvedAt)))).map((row) => `${row.component}@${row.version}`).sort();
  const atRisk = async () => (await listIndirectPackages(t.db, t.workspaceId, appId)).filter((row) => row.isAtRisk).map((row) => `${row.name}@${row.version}`).sort();

  it('AC1 end to end (LetStay): after a report that removed nothing left repository rows at risk, one more production report (new build id) clears rows, risk and notices; a re-run (same build id) changes nothing', async () => {
    await applyIndirectPackages(t.db, t.workspaceId, appId, [indirect('cross-spawn', '7.0.6'), indirect('ws', '8.21.0'), indirect('ws', '8.21.3')], {}, NOW);
    // The report before [154]: simulated with an add-only report, which removes nothing (as the old rule did for null rows).
    const first = await receiveDeployReport(t.db, t.workspaceId, appId, prod('9001', [indirect('cross-spawn', '7.1.2'), indirect('ws', '8.23.1')]), {now: NOW, isAddOnly: true});
    await checkDeployedVersions(t.db, t.workspaceId, first.report.id);
    expect(await openMatches()).toEqual(['cross-spawn@7.0.6', 'ws@8.21.0, 8.21.3']);

    const rerun = await receiveDeployReport(t.db, t.workspaceId, appId, prod('9001', [indirect('cross-spawn', '7.1.2'), indirect('ws', '8.23.1')]), {now: NOW});
    expect(rerun.isNew, 'Re-run jobs keeps github.run_id: recorded once, nothing applied').toBe(false);
    expect(await atRisk()).toEqual(['cross-spawn@7.0.6', 'ws@8.21.0', 'ws@8.21.3']);

    const next = await receiveDeployReport(t.db, t.workspaceId, appId, prod('9002', [indirect('cross-spawn', '7.1.2'), indirect('ws', '8.23.1')]), {now: NOW});
    await checkDeployedVersions(t.db, t.workspaceId, next.report.id);
    expect(await atRisk()).toEqual([]);
    expect(await openMatches()).toEqual([]);
  }, 60_000);

  it('AC3: a repository-read package the report does not list stays (it may be another component\'s): no notice flips between deploys and nightly re-reads', async () => {
    await applyIndirectPackages(t.db, t.workspaceId, appId, [indirect('cross-spawn', '7.0.6'), indirect('bull-only', '1.0.0', ['bull'])], {}, NOW);
    const web1 = await receiveDeployReport(t.db, t.workspaceId, appId, prod('7001', [indirect('cross-spawn', '7.1.2')], 'web'), {now: NOW});
    await checkDeployedVersions(t.db, t.workspaceId, web1.report.id);
    expect(await atRisk(), 'cross-spawn takes the version web runs; bull-only (the worker\'s, never reported) stays').toEqual(['bull-only@1.0.0']);
    // The nightly re-read while deploys are the truth adds only names the app lacks: nothing changes.
    await applyIndirectPackages(t.db, t.workspaceId, appId, [indirect('cross-spawn', '7.0.6'), indirect('bull-only', '1.0.0', ['bull'])], {isNewPackagesOnly: true}, NOW);
    await checkAfterWrite(t.db, t.workspaceId, appId);
    expect(await openMatches()).toEqual(['bull-only@1.0.0']);
    const web2 = await receiveDeployReport(t.db, t.workspaceId, appId, prod('7002', [indirect('cross-spawn', '7.1.2')], 'web'), {now: NOW});
    await checkDeployedVersions(t.db, t.workspaceId, web2.report.id);
    expect(await openMatches(), 'an identical web build closes nothing').toEqual(['bull-only@1.0.0']);
    const changed = await t.db.select({buildId: changeLogEntries.buildId}).from(changeLogEntries).where(and(eq(changeLogEntries.buildId, '7002'), eq(changeLogEntries.kind, CHANGE_KIND.indirectPackagesChanged)));
    expect(changed, 'and changes nothing').toEqual([]);
  }, 60_000);
});
