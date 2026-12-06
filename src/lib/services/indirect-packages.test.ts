import {randomBytes} from 'node:crypto';
import {drizzle} from 'drizzle-orm/pglite';
import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {ADVISORY_POINTS, ADVISORY_SEVERITY, APP_KIND, CHANGE_KIND, GITHUB_API_URL, HEALTH_STATUS, MONITORING_FOLLOW_UP_BUDGET_MS, NPM_REGISTRY_URL, OSV_API_URL, OSV_BATCH_SIZE, SYNC_SOURCE} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import * as schema from '@/lib/db/schema';
import {changeLogEntries} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApp, getApp, listActiveApps} from './apps';
import {refreshDependencyHealth} from './dependency-health';
import {importDependencies} from './dependency-import';
import {listIndirectPackages} from './indirect-packages';
import {listNotices} from './notices';
import {createPackageSources, type PackageSources} from './package-sources';
import {createPerson} from './people';
import {addCredential, linkRepository, syncRepository} from './source-sync';
import {fakeRegistry, type FakeRegistry} from './test/fake-registry';

/** [130] Indirect packages stored, checked against OSV, counted like direct ones, and turned into notices. Fictional data only. */

/** express brings in body-parser, debug 2.6.9 and ms; quill-forms brings in its own debug 4. lint-kit is a dev tool. */
function lockfile(bodyParser = '1.20.3'): string {
  return JSON.stringify({
    name: 'harbor-portal',
    lockfileVersion: 3,
    packages: {
      '': {name: 'harbor-portal', dependencies: {express: '^4.21.0', 'quill-forms': '^3.9.0'}, devDependencies: {'lint-kit': '9.2.0'}},
      'node_modules/express': {version: '4.21.2', dependencies: {'body-parser': bodyParser, debug: '2.6.9'}},
      'node_modules/body-parser': {version: bodyParser, dependencies: {debug: '2.6.9'}},
      'node_modules/debug': {version: '2.6.9', dependencies: {ms: '2.0.0'}},
      'node_modules/ms': {version: '2.0.0'},
      'node_modules/quill-forms': {version: '3.9.0', dependencies: {debug: '^4.3.0'}},
      'node_modules/quill-forms/node_modules/debug': {version: '4.3.7'},
      'node_modules/lint-kit': {version: '9.2.0', dev: true},
    },
  });
}

const REGISTRY: FakeRegistry = {
  latest: {express: '4.21.2', 'quill-forms': '3.9.0', 'lint-kit': '9.2.0'},
  advisories: {
    'body-parser@1.20.3': [{id: 'GHSA-bdyp-2222-bbbb', severity: 'CRITICAL', summary: 'Prototype pollution in body-parser'}],
    'debug@2.6.9': [{id: 'GHSA-dbug-1111-aaaa', severity: 'HIGH', summary: 'Regular expression denial of service in debug', fixed: {debug: ['3.1.0', '2.6.10']}}],
    'ms@2.0.0': [{id: 'GHSA-msms-3333-cccc', severity: 'MODERATE', summary: 'Inefficient parsing in ms'}],
  },
};
const INDIRECT_NAMES = ['body-parser', 'debug', 'ms'];

const TOKEN = 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop';
const ACTOR = {name: 'Morgan Admin', keyId: null};

/** A fake GitHub holding one repository with a package-lock.json. */
function fakeGitHub(lock: string): typeof fetch {
  return (async (input: string | URL) => {
    const path = String(input).replace(GITHUB_API_URL, '');
    if (path === '/repos/octo-org/portal') return Response.json({default_branch: 'main', pushed_at: '2026-11-27T10:00:00Z', archived: false});
    return path.startsWith('/repos/octo-org/portal/contents/package-lock.json') ? new Response(lock) : new Response('{"message":"Not Found"}', {status: 404});
  }) as typeof fetch;
}

describe('[130] indirect packages', () => {
  let t: TestDb;
  let appId: string;
  let ownerId: string;
  const indirect = async (id = appId) => (await listIndirectPackages(t.db, t.workspaceId, id)).map((item) => `${item.name}@${item.version} via ${item.via.join(', ')}`).sort();
  const check = (sources: PackageSources = createPackageSources(fakeRegistry(REGISTRY).fetch)) => refreshDependencyHealth(t.db, t.workspaceId, appId, {sources});

  beforeEach(async () => {
    t = await createTestDb();
    ownerId = (await createPerson(t.db, t.workspaceId, {name: 'Ada Owner', email: 'ada@example.test'})).id;
    appId = (await createApp(t.db, t.workspaceId, {name: 'Harbor Portal', kind: APP_KIND.inHouse, ownerId})).id;
  });

  afterEach(() => vi.unstubAllEnvs());

  it('AC1: a package file import and a repository read store each indirect package by name and exact version; a later package.json leaves them as they are', async () => {
    await importDependencies(t.db, t.workspaceId, appId, lockfile());
    const expected = ['body-parser@1.20.3 via express', 'debug@2.6.9 via express', 'debug@4.3.7 via quill-forms', 'ms@2.0.0 via express'];
    expect(await indirect()).toEqual(expected);

    await importDependencies(t.db, t.workspaceId, appId, JSON.stringify({name: 'harbor-portal', dependencies: {express: '^4.21.0'}}));
    expect(await indirect(), 'a package.json cannot say what is installed').toEqual(expected);

    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    const synced = (await createApp(t.db, t.workspaceId, {name: 'Northwind Portal', kind: APP_KIND.inHouse, ownerId})).id;
    const credential = await addCredential(t.db, t.workspaceId, {label: 'Read-only portal token', token: TOKEN}, ACTOR);
    await linkRepository(t.db, t.workspaceId, synced, {owner: 'octo-org', name: 'portal', credentialId: credential.id});
    await syncRepository(t.db, t.workspaceId, synced, fakeGitHub(lockfile()));
    expect(await indirect(synced)).toEqual(expected);
  }, 60_000);

  it('AC4: indirect packages are checked against OSV only, in one batch call, with the first fixed version, never for Update available', async () => {
    await importDependencies(t.db, t.workspaceId, appId, lockfile());
    const registry = fakeRegistry(REGISTRY);
    await check(createPackageSources(registry.fetch));

    const npmAsked = registry.requests.filter(({url}) => url.startsWith(NPM_REGISTRY_URL)).map(({url}) => decodeURIComponent(url.slice(NPM_REGISTRY_URL.length + 1)));
    expect(npmAsked.filter((name) => INDIRECT_NAMES.includes(name)), 'no latest-version lookup for an indirect package').toEqual([]);
    const batches = registry.requests.filter(({url}) => url === `${OSV_API_URL}/querybatch`).map(({body}) => JSON.parse(body ?? '{}').queries.length);
    expect(batches, 'the direct packages, then all four indirect ones in one call').toEqual([3, 4]);

    const debug = (await listIndirectPackages(t.db, t.workspaceId, appId)).find((item) => item.name === 'debug' && item.version === '2.6.9');
    expect(debug).toMatchObject({checkError: null, advisories: [{id: 'GHSA-dbug-1111-aaaa', severity: ADVISORY_SEVERITY.high, fixedVersion: '2.6.10'}]});
    expect(debug?.checkedAt).toBeInstanceOf(Date);
    expect(debug).not.toHaveProperty('latestVersion');
  });

  it('edge: when the check runs out of time on the direct packages, the indirect ones keep what they had and go first next time', async () => {
    await importDependencies(t.db, t.workspaceId, appId, lockfile());
    const limit = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(limit.signal);
    const asked: string[][] = [];
    const sources: PackageSources = {
      latestVersion: async () => '1.0.0',
      async advisories(packages) {
        asked.push(packages.map(({name}) => name));
        limit.abort(new DOMException('The operation timed out', 'TimeoutError'));
        return packages.map(() => []);
      },
    };
    await refreshDependencyHealth(t.db, t.workspaceId, appId, {sources, budgetMs: MONITORING_FOLLOW_UP_BUDGET_MS});
    timeout.mockRestore();
    expect(asked, 'only the direct packages were asked about').toHaveLength(1);
    expect((await listIndirectPackages(t.db, t.workspaceId, appId)).every((item) => item.checkedAt === null)).toBe(true);

    await check();
    expect((await listIndirectPackages(t.db, t.workspaceId, appId)).every((item) => item.checkedAt !== null)).toBe(true);
  });

  it('AC5: a Critical or High (or unrated) advisory on an indirect package counts as on a direct one (at-risk count, score, notice, Applications); Moderate and Low are shown only', async () => {
    await importDependencies(t.db, t.workspaceId, appId, lockfile());
    await check();

    const app = await getApp(t.db, t.workspaceId, appId);
    expect(app.indirectPackages).toMatchObject({count: 4, atRisk: 2});
    expect(app.indirectPackages.withAdvisories.map((item) => [item.name, item.isAtRisk])).toEqual([['body-parser', true], ['debug', true], ['ms', false]]);
    const deductions = app.health.dimensions.dependencies?.deductions ?? [];
    expect(deductions.map((item) => [item.label, item.points])).toEqual([
      ['Critical advisory in body-parser 1.20.3 (indirect)', ADVISORY_POINTS[ADVISORY_SEVERITY.critical]],
      ['High advisory in debug 2.6.9 (indirect)', ADVISORY_POINTS[ADVISORY_SEVERITY.high]],
    ]);
    const open = await listNotices(t.db, t.workspaceId, {appId});
    expect(open.map((notice) => [notice.externalId, notice.matches.map((match) => match.component)]).sort()).toEqual([
      ['GHSA-bdyp-2222-bbbb', ['body-parser']],
      ['GHSA-dbug-1111-aaaa', ['debug']],
    ]);
    // The Applications list (and the Overview, which reads it and the notices) scores the app the same way.
    const listed = (await listActiveApps(t.db, t.workspaceId)).find((row) => row.id === appId);
    expect(listed?.health.score).toBe(app.health.score);
  });

  it('edge: one advisory costs points once per app: not again on a second indirect version, nor on an indirect package when a direct one already counts it', async () => {
    const registry = {latest: {...REGISTRY.latest, debug: '4.4.0'}, advisories: {...REGISTRY.advisories, 'debug@4.3.7': REGISTRY.advisories?.['debug@2.6.9'] ?? []}};
    const labels = async () => ((await getApp(t.db, t.workspaceId, appId)).health.dimensions.dependencies?.deductions ?? []).map((item) => item.label).filter((label) => label.includes('advisory'));
    await importDependencies(t.db, t.workspaceId, appId, lockfile());
    await check(createPackageSources(fakeRegistry(registry).fetch));
    expect(await labels(), 'debug 2.6.9 and 4.3.7 share the advisory').toEqual(['Critical advisory in body-parser 1.20.3 (indirect)', 'High advisory in debug 2.6.9 (indirect)']);

    // The app lists debug 2.6.9 itself now: the direct package counts the advisory, and debug 4.3.7 does not again.
    const withDirectDebug = JSON.parse(lockfile());
    withDirectDebug.packages[''].dependencies.debug = '2.6.9';
    await importDependencies(t.db, t.workspaceId, appId, JSON.stringify(withDirectDebug));
    await check(createPackageSources(fakeRegistry(registry).fetch));
    expect(await labels()).toEqual(['Critical advisory in body-parser 1.20.3 (indirect)', 'High advisory in debug 2.6.9']);
  });

  it('edge: an unrated advisory on an indirect package counts as an unrated one on a direct package does, and puts the package at risk: unknown is never a pass', async () => {
    const registry = {...REGISTRY, advisories: {...REGISTRY.advisories, 'ms@2.0.0': [{id: 'GHSA-msms-9999-zzzz', summary: 'Unrated parsing issue in ms'}]}};
    await importDependencies(t.db, t.workspaceId, appId, lockfile());
    await check(createPackageSources(fakeRegistry(registry).fetch));
    const app = await getApp(t.db, t.workspaceId, appId);
    expect(app.indirectPackages.withAdvisories.find((item) => item.name === 'ms')).toMatchObject({isAtRisk: true, advisories: [{severity: ADVISORY_SEVERITY.unknown}]});
    expect(app.health.dimensions.dependencies?.deductions.find((item) => item.label.includes(' ms '))).toMatchObject({label: 'Unrated advisory in ms 2.0.0 (indirect)', points: ADVISORY_POINTS[ADVISORY_SEVERITY.unknown]});
  });

  it('edge: when OSV gives no answer for the indirect packages, the app is not left green: its health flags the failed check and reads stale, and the Indirect header counts them', async () => {
    await importDependencies(t.db, t.workspaceId, appId, lockfile());
    const clean = () => createPackageSources(fakeRegistry({latest: REGISTRY.latest}).fetch);
    await check(clean());
    expect((await getApp(t.db, t.workspaceId, appId)).health).toMatchObject({status: HEALTH_STATUS.ok, hasFailedCheck: false});

    // The direct packages are answered; the indirect batch is not (an OSV outage part-way).
    const good = clean();
    let calls = 0;
    const indirectDown: PackageSources = {
      latestVersion: good.latestVersion,
      async advisories(packages, signal) {
        calls++;
        if (calls > 1) throw new Error('OSV answered 503');
        return good.advisories(packages, signal);
      },
    };
    await check(indirectDown);
    const app = await getApp(t.db, t.workspaceId, appId);
    expect(app.health).toMatchObject({status: HEALTH_STATUS.stale, hasFailedCheck: true});
    expect(app.indirectPackages).toMatchObject({count: 4, failed: 4, notChecked: 0});
  });

  it('edge: indirect packages OSV has not answered for yet count in coverage, as not covered', async () => {
    await importDependencies(t.db, t.workspaceId, appId, lockfile());
    expect((await getApp(t.db, t.workspaceId, appId)).indirectPackages).toMatchObject({count: 4, notChecked: 4});
    expect((await getApp(t.db, t.workspaceId, appId)).health.coverage).toEqual({checked: 0, total: 7});
    await check();
    expect((await getApp(t.db, t.workspaceId, appId)).health.coverage).toEqual({checked: 7, total: 7});
  });

  it('AC7: the notice names the direct package that brings it in and the fixed version, or says OSV lists none, and says to update it or mark it Not affected', async () => {
    await importDependencies(t.db, t.workspaceId, appId, lockfile());
    await check();
    const reasons = Object.fromEntries((await listNotices(t.db, t.workspaceId, {appId})).map((notice) => [notice.externalId, notice.matches[0].matchReason]));

    expect(reasons['GHSA-dbug-1111-aaaa']).toBe(
      'Harbor Portal uses debug 2.6.9 as an indirect package, brought in by express, which OSV lists as affected by GHSA-dbug-1111-aaaa. ' +
        'It needs debug 2.6.10 or later: update express to a version that brings in a fixed one, or mark the advisory Not affected.',
    );
    expect(reasons['GHSA-bdyp-2222-bbbb']).toContain('OSV lists no fixed version of body-parser yet: update express');
  });

  it('a package file import and a repository read each record one summary fact for their indirect packages, not one per package', async () => {
    const facts = () => t.db.select({source: changeLogEntries.source, toValue: changeLogEntries.toValue}).from(changeLogEntries).where(eq(changeLogEntries.kind, CHANGE_KIND.indirectPackagesChanged));
    await importDependencies(t.db, t.workspaceId, appId, lockfile());
    expect(await facts(), 'a file someone imported').toEqual([{source: SYNC_SOURCE.fileImport, toValue: '3'}]);

    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    const credential = await addCredential(t.db, t.workspaceId, {label: 'Read-only portal token', token: TOKEN}, ACTOR);
    await linkRepository(t.db, t.workspaceId, appId, {owner: 'octo-org', name: 'portal', credentialId: credential.id});
    await syncRepository(t.db, t.workspaceId, appId, fakeGitHub(lockfile('1.20.4')));
    expect(await facts(), 'body-parser moved: one name changed').toEqual([
      {source: SYNC_SOURCE.fileImport, toValue: '3'},
      {source: SYNC_SOURCE.github, toValue: '1'},
    ]);
    await syncRepository(t.db, t.workspaceId, appId, fakeGitHub(lockfile('1.20.4')));
    expect(await facts(), 'nothing changed, nothing recorded').toHaveLength(2);
  }, 60_000);

  it('AC11: 3,000 runtime packages import, check and render within budgets, with a few statements and OSV calls per batch, never per package', async () => {
    const DIRECT = 60;
    const EACH = 49;
    const packages: Record<string, unknown> = {};
    const direct: Record<string, string> = {};
    for (let d = 0; d < DIRECT; d++) {
      const needs = Object.fromEntries(Array.from({length: EACH}, (_, n) => [`harbor-lib-${d}-${n}`, '1.0.0']));
      direct[`harbor-app-${d}`] = '1.0.0';
      packages[`node_modules/harbor-app-${d}`] = {version: '1.0.0', dependencies: needs};
      Object.keys(needs).forEach((name) => (packages[`node_modules/${name}`] = {version: '1.0.0'}));
    }
    const text = JSON.stringify({lockfileVersion: 3, packages: {'': {dependencies: direct}, ...packages}});
    let statements = 0;
    const counted = drizzle(t.client, {schema, logger: {logQuery: () => statements++}}) as unknown as AppDatabase;
    const registry = fakeRegistry({latest: Object.fromEntries(Object.keys(direct).map((name) => [name, '1.0.0']))});
    const timed = async (work: () => Promise<unknown>) => {
      statements = 0;
      const started = performance.now();
      await work();
      return {ms: performance.now() - started, statements};
    };

    const imported = await timed(() => importDependencies(counted, t.workspaceId, appId, text));
    const checked = await timed(() => refreshDependencyHealth(counted, t.workspaceId, appId, {sources: createPackageSources(registry.fetch), budgetMs: MONITORING_FOLLOW_UP_BUDGET_MS}));
    const rendered = await timed(async () => {
      await getApp(counted, t.workspaceId, appId);
      await listIndirectPackages(counted, t.workspaceId, appId);
    });

    expect((await listIndirectPackages(t.db, t.workspaceId, appId)).length).toBe(DIRECT * EACH);
    const osvCalls = registry.requests.filter(({url}) => url === `${OSV_API_URL}/querybatch`).length;
    expect(osvCalls).toBe(1 + Math.ceil((DIRECT * EACH) / OSV_BATCH_SIZE));
    expect({import: imported.statements < 100, check: checked.statements < 200, render: rendered.statements < 100}).toEqual({import: true, check: true, render: true});
    expect({import: imported.ms < 10_000, check: checked.ms < MONITORING_FOLLOW_UP_BUDGET_MS, render: rendered.ms < 3_000}).toEqual({import: true, check: true, render: true});
  }, 120_000);
});
