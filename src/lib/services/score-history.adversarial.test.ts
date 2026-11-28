import {and, eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {ADVISORY_SEVERITY, ADVISORY_SOURCE, APP_KIND, AUDIT_ACTION, DEPENDENCY_CHECK_ERROR, SCORE_CAUSE} from '@/lib/constants';
import {callApi, type RequestOptions} from '@/lib/api/test/client';
import {appDependencies, auditEvents, scoreSnapshots} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApiKey} from './api-keys';
import {createApp, updateApp} from './apps';
import {addDependency} from './dependencies';
import {replaceAdvisories} from './dependency-advisories';
import {addHosting} from './hosting';
import {refreshWorkspaceHealth} from './monitoring';
import {listAuditEvents} from './notice-actions';
import {createPackageSources} from './package-sources';
import {syncAppNotices, syncAppNoticesSafely, syncWorkspaceNotices} from './notices';
import {createPerson} from './people';
import {recordScoreBaselines, recordScoreChange, scoreHistory} from './score-history';
import {fakeRegistry} from './test/fake-registry';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** ADV-33: adversarial review of [33] score snapshots, kept as regression tests (each failed on 0fcd84a). */

const T1 = new Date('2026-11-28T09:00:00Z');
const T2 = new Date('2026-11-28T10:00:00Z');
const T3 = new Date('2026-11-28T11:00:00Z');
const critical = (id: string) => ({id, aliases: [], severity: ADVISORY_SEVERITY.critical, summary: `Flaw ${id}`});

describe('ADV-33 score history (service)', () => {
  let ownerId: string;

  beforeEach(async () => {
    t = await createTestDb();
    ownerId = (await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'})).id;
  });

  const newApp = async (name: string) => (await createApp(t.db, t.workspaceId, {name, kind: APP_KIND.inHouse, ownerId})).id;
  /** A dependency as if the registry and OSV had answered (score 100 to start from). */
  async function checkedDependency(appId: string, name: string) {
    const dependency = await addDependency(t.db, t.workspaceId, appId, {name, currentVersion: '1.0.0'});
    await t.db.update(appDependencies).set({checkedAt: T1, latestVersion: '1.0.0', checkError: null}).where(eq(appDependencies.id, dependency.id));
    return dependency;
  }
  const osv = (dependencyId: string, list: ReturnType<typeof critical>[]) => replaceAdvisories(t.db, {id: dependencyId, workspaceId: t.workspaceId}, ADVISORY_SOURCE.osv, list);
  const scoreEvents = async (appId: string) => (await listAuditEvents(t.db, t.workspaceId, {appId})).filter((event) => event.action === AUDIT_ACTION.scoreChanged);

  it('ADV33-1 one finding replaced by another of the same weight is stored and explained, so the next note names the right finding', async () => {
    const appId = await newApp('Portal');
    const alpha = await checkedDependency(appId, 'alpha-lib');
    const beta = await checkedDependency(appId, 'beta-lib');
    await osv(alpha.id, [critical('GHSA-aaaa-0001-xxxx')]);
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyCheck, T1);
    // alpha's flaw is fixed upstream; beta gets a new critical one in the same check.
    await osv(alpha.id, []);
    await osv(beta.id, [critical('GHSA-bbbb-0002-yyyy')]);
    const storedOnSwap = await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyCheck, T2);
    // beta's flaw is fixed too: the score goes back to 100.
    await osv(beta.id, []);
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyCheck, T3);

    const history = await scoreHistory(t.db, t.workspaceId, appId);
    const [latest] = await scoreEvents(appId);
    expect({
      storedOnSwap,
      rationaleBeforeFix: history.at(-2)?.deductions.map((row) => row.label),
      note: latest.note,
    }).toEqual({
      storedOnSwap: true,
      rationaleBeforeFix: ['Critical advisory in beta-lib 1.0.0'],
      note: 'Dependency check: gone: Critical advisory in beta-lib 1.0.0 (+10)',
    });
  });

  it('ADV33-2 of two findings with the same label (two critical advisories on one package), the note names the one that went', async () => {
    const appId = await newApp('Portal');
    const dependency = await checkedDependency(appId, 'left-pad');
    await osv(dependency.id, [critical('GHSA-aaaa-0001-xxxx'), critical('GHSA-bbbb-0002-yyyy')]);
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyCheck, T1);
    await osv(dependency.id, [critical('GHSA-aaaa-0001-xxxx')]);
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyCheck, T2);
    const [latest] = await scoreEvents(appId);
    expect([latest.fromValue, latest.toValue]).toEqual(['80', '90']);
    expect(latest.note, 'the advisory that went (GHSA-bbbb-0002-yyyy) is named').toContain('gone');
  });

  it('ADV33-3 day one: the first daily run on existing data stores silent baselines, with no score-change event', async () => {
    const appIds = [await newApp('Portal'), await newApp('Billing'), await newApp('Intranet')];
    for (const appId of appIds) {
      const dependency = await checkedDependency(appId, 'left-pad');
      await osv(dependency.id, [critical('GHSA-aaaa-0001-xxxx')]);
      await syncAppNotices(t.db, t.workspaceId, appId, T1);
    }
    // The scores (90) existed before this PR deployed: no snapshot history at all. The daily job then runs once.
    await t.db.delete(scoreSnapshots);
    await syncWorkspaceNotices(t.db, t.workspaceId, T2);
    const events = (await listAuditEvents(t.db, t.workspaceId)).filter((event) => event.action === AUDIT_ACTION.scoreChanged);
    expect(events, 'no score changed, so no score-change event (snapshots as the baseline are fine)').toEqual([]);
  });

  it('ADV33-3b start-up after a deploy stores each app\'s score as a silent baseline, so the first real change is explained against it', async () => {
    const appId = await newApp('Portal');
    const dependency = await checkedDependency(appId, 'left-pad');
    await osv(dependency.id, [critical('GHSA-aaaa-0001-xxxx')]);
    await t.db.delete(scoreSnapshots);
    await recordScoreBaselines(t.db, t.workspaceId);
    await recordScoreBaselines(t.db, t.workspaceId);
    expect(await scoreEvents(appId)).toEqual([]);
    await osv(dependency.id, []);
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyCheck, T2);
    const [event] = await scoreEvents(appId);
    expect(event).toMatchObject({fromValue: '90', toValue: '100', note: 'Dependency check: gone: Critical advisory in left-pad 1.0.0 (+10)'});
  });

  it('ADV33-4 a status-only change (a source outage makes a clean score stale) is explained by the status in its note', async () => {
    const appId = await newApp('Portal');
    const dependency = await checkedDependency(appId, 'left-pad');
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyCheck, T1);
    await t.db.update(appDependencies).set({checkError: DEPENDENCY_CHECK_ERROR.unavailable}).where(eq(appDependencies.id, dependency.id));
    await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.dependencyCheck, T2);
    const [latest] = await scoreEvents(appId);
    expect(latest.note ?? '', 'the reason (status now stale) is in the note').toMatch(/stale/i);
  });

  it('ADV33-8 an end-of-support date that passed overnight is recorded as dates passing, never blamed on the next unrelated edit (a rename)', async () => {
    vi.useFakeTimers({toFake: ['Date'], now: new Date('2026-12-01T12:00:00Z')});
    try {
      const appId = await newApp('Portal');
      await addHosting(t.db, t.workspaceId, appId, {provider: 'Self-hosted box', service: 'VM', endOfSupportOn: '2026-12-10'});
      await recordScoreChange(t.db, t.workspaceId, appId, SCORE_CAUSE.hostingEdit);
      // Support ends on 10 December; on the 11th, before the daily job, someone renames the app.
      vi.setSystemTime(new Date('2026-12-11T08:00:00Z'));
      await updateApp(t.db, t.workspaceId, appId, {name: 'Customer Portal'});
      await syncAppNoticesSafely(t.db, t.workspaceId, appId, SCORE_CAUSE.appEdit);
      const [latest] = await scoreEvents(appId);
      expect(latest.note ?? '', 'the rename did not change the score').not.toMatch(/^Application edited/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ADV33-10 in the daily job, an end of support that passed overnight is recorded once as the daily check, not blamed on the dependency check', async () => {
    vi.useFakeTimers({toFake: ['Date'], now: new Date('2026-12-01T03:00:00Z')});
    try {
      const appId = await newApp('Portal');
      await addDependency(t.db, t.workspaceId, appId, {name: 'left-pad', currentVersion: '1.0.0'});
      await addHosting(t.db, t.workspaceId, appId, {provider: 'Self-hosted box', service: 'VM', endOfSupportOn: '2026-12-10'});
      const options = {
        packageSources: createPackageSources(fakeRegistry({latest: {'left-pad': '1.0.0'}}).fetch),
        hosting: {fetchText: async () => Promise.reject(new Error('offline'))},
      };
      await refreshWorkspaceHealth(t.db, t.workspaceId, options);
      vi.setSystemTime(new Date('2026-12-11T03:00:00Z'));
      await refreshWorkspaceHealth(t.db, t.workspaceId, options);
      const events = await scoreEvents(appId);
      const passed = events.find((event) => event.note?.includes('is past end of support'));
      expect(passed?.note ?? '', 'the dependency check found nothing new').not.toMatch(/^Dependency check/);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('ADV-33 score history (through the API)', () => {
  let key: string;
  const api = (method: string, url: string, options?: RequestOptions) => callApi(key, method, url, options);

  beforeEach(async () => {
    t = await createTestDb();
    key = (await createApiKey(t.db, t.workspaceId, 'Adv client')).key;
    vi.stubGlobal('fetch', fakeRegistry({latest: {'left-pad': '1.0.0', 'right-pad': '1.0.0'}}).fetch);
  });
  afterEach(() => vi.unstubAllGlobals());

  async function newApp(): Promise<string> {
    const owner = await api('POST', '/api/people', {body: {name: 'Owner', email: 'owner@example.test'}});
    return (await api('POST', '/api/apps', {body: {name: 'Portal', kind: APP_KIND.inHouse, ownerId: owner.body.person.id}})).body.app.id;
  }
  const causes = async (appId: string) =>
    (await t.db.select({cause: scoreSnapshots.cause, score: scoreSnapshots.score}).from(scoreSnapshots).where(eq(scoreSnapshots.appId, appId)).orderBy(scoreSnapshots.computedAt)).map((row) => `${row.score}:${row.cause}`);

  it('ADV33-5 a vulnerability typed by hand (a data edit) is recorded as a dependency edit, on add and on edit', async () => {
    const appId = await newApp();
    await api('POST', `/api/apps/${appId}/dependencies`, {body: {name: 'left-pad', currentVersion: '1.0.0'}});
    const added = await api('POST', `/api/apps/${appId}/dependencies`, {body: {name: 'right-pad', currentVersion: '1.0.0', vulnerabilities: ['CVE-2026-1111']}});
    expect(added.status).toBe(201);
    await api('PATCH', `/api/apps/${appId}/dependencies/${added.body.dependency.id}`, {body: {vulnerabilities: ['CVE-2026-1111', 'CVE-2026-2222']}});
    const history = await causes(appId);
    const notes = (await listAuditEvents(t.db, t.workspaceId, {appId})).filter((event) => event.action === AUDIT_ACTION.scoreChanged).map((event) => event.note);
    expect(history.slice(-2)).toEqual([`98:${SCORE_CAUSE.dependencyEdit}`, `96:${SCORE_CAUSE.dependencyEdit}`]);
    expect(notes[0]).toMatch(/^Dependencies edited: new: /);
  });

  it('ADV33-6 an end-of-support date typed with a new hosting row (a data edit) is recorded as a hosting edit', async () => {
    vi.stubGlobal('fetch', async () => new Response('unavailable', {status: 503}));
    const appId = await newApp();
    const added = await api('POST', `/api/apps/${appId}/hosting`, {body: {provider: 'Self-hosted box', service: 'VM', endOfSupportOn: '2026-01-31'}});
    expect(added.status).toBe(201);
    const history = await causes(appId);
    const events = await t.db.select({note: auditEvents.note}).from(auditEvents).where(and(eq(auditEvents.appId, appId), eq(auditEvents.action, AUDIT_ACTION.scoreChanged)));
    expect(history.at(-1)).toMatch(new RegExp(`:${SCORE_CAUSE.hostingEdit}$`));
    expect(events.map((event) => event.note)).toEqual([expect.stringMatching(/^Hosting edited: new: .* past end of support/)]);
  });
});
