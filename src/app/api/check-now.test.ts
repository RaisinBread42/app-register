import {randomBytes} from 'node:crypto';
import {and, eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {ADVISORY_SOURCE, API_KEY_SCOPE, APP_ENVIRONMENT, APP_KIND, CHANGE_KIND, CHECK_NOTICES, CHECK_NOW_DEADLINE_MS, CHECK_READ_STATUS, CSV_CONTENT_TYPE, GITHUB_API_URL, MANIFEST_READ_ORDER, OSV_API_URL, STORED_VERSIONS_ORIGIN} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {appDependencies, appRepositories, apps, dependencyAdvisories, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {OPERATOR_ACTOR} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {checkNow as checkNowService} from '@/lib/services/check-now';
import {checkDeployedVersions, receiveDeployReport} from '@/lib/services/deploy-reports';
import {importDependencies} from '@/lib/services/dependency-import';
import {fakeRegistry, type FakeAdvisory, type FakeRegistry} from '@/lib/services/test/fake-registry';
import type {DependencyCheck} from '@/lib/ui/api-client';
import {checkResultView} from '@/lib/ui/dependency-check';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/**
 * [131] Check now (`POST /api/apps/:id/dependencies/refresh`) reads the linked repository first, then checks the
 * packages, and answers what was read, what changed, what it resolved and what is still open. A fake GitHub stands in
 * front of a fake npm registry and OSV: nothing real is called, and every token, repository and advisory is fictional.
 */

const TOKEN = 'github_pat_11FICTIONAL0000000000_checknowabcdefgh';
const REPO = `${GITHUB_API_URL}/repos/octo-org/portal`;
const LEFT_PAD_ADVISORY: FakeAdvisory = {id: 'GHSA-lp00-0001-0001', severity: 'HIGH', summary: 'left-pad pads too far'};
const QUILL_ADVISORY: FakeAdvisory = {id: 'GHSA-qf00-0002-0002', severity: 'MODERATE', summary: 'quill-forms trusts its input'};

const lockfile = (versions: Record<string, string>) =>
  JSON.stringify({
    lockfileVersion: 3,
    packages: {
      '': {dependencies: Object.fromEntries(Object.keys(versions).map((name) => [name, `^${versions[name]}`]))},
      ...Object.fromEntries(Object.entries(versions).map(([name, version]) => [`node_modules/${name}`, {version}])),
    },
  });

/** What the fake GitHub holds: one file at the root, or GitHub refusing the token. */
type Repo = {lock?: string; packageJson?: string; status?: number};

/** `meanwhile`: something else that happens as GitHub, npm or OSV is called (another writer, the clock running on). */
function fakeOutside(repo: Repo, registryOverrides: Partial<FakeRegistry> = {}, meanwhile?: (url: string) => Promise<void>) {
  const registry = fakeRegistry({
    latest: {'left-pad': '1.3.0', 'quill-forms': '5.0.2', react: '19.2.0'},
    advisories: {'left-pad@1.1.0': [LEFT_PAD_ADVISORY], 'quill-forms@3.9.0': [QUILL_ADVISORY]},
    ...registryOverrides,
  });
  const urls: string[] = [];
  const send = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    urls.push(url);
    if (meanwhile) await meanwhile(url);
    if (url.startsWith(GITHUB_API_URL) && repo.status) return Response.json({message: 'Bad credentials'}, {status: repo.status});
    if (url === REPO) return Response.json({default_branch: 'main', pushed_at: '2026-12-05T10:00:00Z', archived: false});
    if (url === `${REPO}/contents/package-lock.json?ref=main` && repo.lock) return new Response(repo.lock);
    if (url === `${REPO}/contents/package.json?ref=main` && repo.packageJson) return new Response(repo.packageJson);
    if (url.startsWith(GITHUB_API_URL)) return Response.json({message: 'Not Found'}, {status: 404});
    return registry.fetch(url, init);
  });
  return {send, urls};
}

/** The answer as the tab receives it (dates as strings). */
const asJson = (value: unknown) => JSON.parse(JSON.stringify(value)) as DependencyCheck;

describe('[131] Check now reads the repository, then says what was resolved and what is left', () => {
  let key: string;
  let repo: Repo;
  const api = (method: string, url: string, body?: unknown) => callApi(key, method, url, {body});
  const checkNow = (appId: string) => api('POST', `/api/apps/${appId}/dependencies/refresh`);
  const githubCalls = (outside: ReturnType<typeof fakeOutside>) => outside.urls.filter((url) => url.startsWith(GITHUB_API_URL));

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    repo = {lock: lockfile({'left-pad': '1.1.0', 'quill-forms': '3.9.0'})};
    vi.stubGlobal('fetch', fakeOutside(repo).send);
    t = await createTestDb();
    key = (await createApiKey(t.db, t.workspaceId, 'Admin script')).key;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const newApp = async (name: string) => {
    const owner = (await api('POST', '/api/people', {name: 'Avery Owner', email: `avery-${newId().slice(0, 6)}@example.test`})).body.person;
    return (await api('POST', '/api/apps', {name, kind: APP_KIND.inHouse, ownerId: owner.id})).body.app.id as string;
  };
  /** An app linked to octo-org/portal and read once (left-pad 1.1.0 and quill-forms 3.9.0, each with an open advisory). */
  const linkedApp = async () => {
    const appId = await newApp('Northwind Portal');
    const credential = (await api('POST', '/api/settings/source-credentials', {label: 'Read-only', token: TOKEN})).body.credential;
    expect((await api('POST', `/api/apps/${appId}/repository`, {owner: 'octo-org', name: 'portal', credentialId: credential.id})).body.sync).toMatchObject({isOk: true});
    return appId;
  };
  /** The fix landed in the repository: the next read finds these files. */
  const repositoryNowHas = (next: Repo, registry: Partial<FakeRegistry> = {}) => {
    const outside = fakeOutside(next, registry);
    vi.stubGlobal('fetch', outside.send);
    return outside;
  };

  it('AC1: Check now reads the linked repository package file first, then checks the packages it read', async () => {
    const appId = await linkedApp();
    const outside = repositoryNowHas({lock: lockfile({'left-pad': '1.3.0', 'quill-forms': '3.9.0'})});

    const check = await checkNow(appId);

    expect(check.status).toBe(200);
    // [155] The read ends with the production deployments, which this token cannot read (404).
    expect(githubCalls(outside)).toEqual([REPO, ...MANIFEST_READ_ORDER.map((file) => `${REPO}/contents/${file}?ref=main`), `${REPO}/deployments?per_page=100`]);
    const firstRegistryCall = outside.urls.findIndex((url) => !url.startsWith(GITHUB_API_URL));
    expect(firstRegistryCall).toBeGreaterThan(outside.urls.lastIndexOf(`${REPO}/deployments?per_page=100`));
    const app = (await api('GET', `/api/apps/${appId}`)).body.app;
    expect(app.dependencies.map((d: {name: string; currentVersion: string; checkedAt: string | null}) => [d.name, d.currentVersion, d.checkedAt !== null])).toEqual([
      ['left-pad', '1.3.0', true],
      ['quill-forms', '3.9.0', true],
    ]);
    expect(check.body.refresh).toMatchObject({checked: 2, unavailable: 0});
  }, 60_000);

  it('AC2: one action: the repository sync API keeps working for existing callers', async () => {
    const appId = await linkedApp();
    repositoryNowHas({lock: lockfile({'left-pad': '1.3.0'})});

    const synced = await api('POST', `/api/apps/${appId}/repository/sync`);

    expect(synced.status).toBe(200);
    expect(synced.body.sync).toMatchObject({isOk: true, manifestFile: 'package-lock.json'});
  }, 60_000);

  it('AC3: the answer says what was read, what changed, the notices it resolved by package, and what is still open', async () => {
    const appId = await linkedApp();
    repositoryNowHas({lock: lockfile({'left-pad': '1.3.0', 'quill-forms': '3.9.0', react: '19.2.0'})});

    const {body} = await checkNow(appId);

    expect(body.read).toEqual({status: CHECK_READ_STATUS.read, provider: 'github', repository: 'octo-org/portal', branch: 'main', file: 'package-lock.json', error: null, lastGoodReadAt: expect.any(String)});
    expect(body.changes).toEqual([
      {kind: CHANGE_KIND.packageChanged, name: 'left-pad', from: '1.1.0', to: '1.3.0'},
      {kind: CHANGE_KIND.packageAdded, name: 'react', from: null, to: '19.2.0'},
    ]);
    expect(body.resolved).toEqual([expect.objectContaining({component: 'left-pad', externalId: LEFT_PAD_ADVISORY.id, severity: 'high'})]);
    expect(body.stillOpen).toEqual([{name: 'quill-forms', currentVersion: '3.9.0', isIndirect: false, sourceHost: null, notices: [expect.objectContaining({externalId: QUILL_ADVISORY.id, severity: 'medium'})]}]);
    expect(body).toMatchObject({notChecked: 0, notices: CHECK_NOTICES.updated, notApplied: [], productionDeploy: null, storedVersions: []});
  }, 60_000);

  it('AC4: with no repository linked, it checks the stored versions and says where each came from by its latest recorded change, and when', async () => {
    const appId = await newApp('Harbour Bookings');
    const deployedAt = new Date('2026-09-01T09:00:00Z');
    const deployed = [
      {ecosystem: 'npm', name: 'left-pad', version: '1.1.0'},
      {ecosystem: 'npm', name: 'react', version: '19.2.0'},
    ];
    await receiveDeployReport(t.db, t.workspaceId, appId, {buildId: 'build-1', commit: 'abc1234', packages: deployed}, {now: deployedAt});
    // Later a file sent to the import API moves left-pad and adds quill-forms: neither is recorded as a fact.
    await api('POST', `/api/apps/${appId}/dependencies/import`, lockfile({'left-pad': '1.3.0', 'quill-forms': '3.9.0', react: '19.2.0'}));
    const outside = repositoryNowHas({});

    const {body} = await checkNow(appId);

    expect(githubCalls(outside)).toEqual([]);
    expect(body.read).toMatchObject({status: CHECK_READ_STATUS.notLinked, repository: null});
    expect(body.changes).toEqual([]);
    expect(body.storedVersions).toEqual([
      {origin: STORED_VERSIONS_ORIGIN.deployReport, packages: 1, at: deployedAt.toISOString()},
      {origin: STORED_VERSIONS_ORIGIN.unknown, packages: 2, at: null},
    ]);
    expect(body.stillOpen.map((open: {name: string}) => open.name)).toEqual(['quill-forms']);
  }, 60_000);

  it('AC5: when the read fails it says why, checks the last good read versions and names that read date, never as current', async () => {
    const appId = await linkedApp();
    const [before] = await t.db.select({syncedAt: appRepositories.syncedAt}).from(appRepositories).where(eq(appRepositories.appId, appId));
    const outside = repositoryNowHas({status: 401});

    const {body} = await checkNow(appId);

    expect(body.read).toMatchObject({status: CHECK_READ_STATUS.failed, repository: 'octo-org/portal', branch: null, file: 'package-lock.json', lastGoodReadAt: before.syncedAt!.toISOString()});
    expect(body.read.error).toMatch(/token/i);
    expect(body.changes).toEqual([]);
    expect(outside.urls.some((url) => url.startsWith('https://registry.npmjs.org/left-pad'))).toBe(true);
    expect(body.storedVersions).toEqual([{origin: STORED_VERSIONS_ORIGIN.repository, packages: 2, at: before.syncedAt!.toISOString()}]);
    expect(body.stillOpen).toHaveLength(2);
  }, 60_000);

  it('AC6: Check now is safe to repeat: a second one answers for itself, with nothing left to resolve or change', async () => {
    const appId = await linkedApp();
    repositoryNowHas({lock: lockfile({'left-pad': '1.3.0', 'quill-forms': '5.0.2'})});
    const first = await checkNow(appId);
    expect(first.body.resolved).toHaveLength(2);

    const second = await api('POST', `/api/apps/${appId}/dependencies/refresh`);

    expect(second.status).toBe(200);
    expect(second.body).toMatchObject({changes: [], resolved: [], stillOpen: [], read: {status: CHECK_READ_STATUS.read}});
  }, 60_000);

  it('edge: a read that changes nothing says no package changes and checks again', async () => {
    const appId = await linkedApp();

    const {body} = await checkNow(appId);

    expect(body).toMatchObject({changes: [], resolved: [], read: {status: CHECK_READ_STATUS.read}});
    expect(body.refresh.checked).toBe(2);
  }, 60_000);

  it('edge: an archived app is not read or checked (404)', async () => {
    const appId = await linkedApp();
    expect((await api('POST', `/api/apps/${appId}/archive`)).status).toBe(200);
    const outside = repositoryNowHas({lock: lockfile({'left-pad': '1.3.0'})});

    expect((await checkNow(appId)).status).toBe(404);
    expect(outside.urls).toEqual([]);
  }, 60_000);

  it('edge: a repository whose file moved from package-lock.json to package.json is read from package.json', async () => {
    const appId = await linkedApp();
    repositoryNowHas({packageJson: JSON.stringify({name: 'portal', dependencies: {'left-pad': '^1.3.0', 'quill-forms': '^3.9.0'}})});

    const {body} = await checkNow(appId);

    expect(body.read).toMatchObject({status: CHECK_READ_STATUS.read, file: 'package.json'});
    expect(body.changes).toEqual([{kind: CHANGE_KIND.packageChanged, name: 'left-pad', from: '1.1.0', to: '1.3.0'}]);
    const [repository] = await t.db.select({manifestFile: appRepositories.manifestFile}).from(appRepositories).where(eq(appRepositories.appId, appId));
    expect(repository.manifestFile).toBe('package.json');
  }, 60_000);

  it('edge: a notice recorded by hand on a package stays open until the record is removed, then Check now lists it as resolved', async () => {
    const appId = await newApp('Harbour Bookings');
    const dependency = (await api('POST', `/api/apps/${appId}/dependencies`, {name: 'react', currentVersion: '19.2.0', vulnerabilities: ['CVE-2026-0131']})).body.dependency;
    // Removed outside a write that syncs notices (as a read the network could not finish would leave it).
    await t.db.delete(dependencyAdvisories).where(and(eq(dependencyAdvisories.dependencyId, dependency.id), eq(dependencyAdvisories.source, ADVISORY_SOURCE.manual)));

    const {body} = await checkNow(appId);

    expect(body.resolved).toEqual([expect.objectContaining({component: 'react', externalId: 'CVE-2026-0131'})]);
    expect(body.stillOpen).toEqual([]);
  }, 60_000);

  it('a snooze whose date has come counts as still open, as the notice inbox reads it; one still in force does not', async () => {
    const appId = await linkedApp();
    await t.client.query(`update app_notice_matches set status = 'snoozed', snoozed_until = current_date - 1 where app_id = $1 and component = 'quill-forms'`, [appId]);
    await t.client.query(`update app_notice_matches set status = 'snoozed', snoozed_until = current_date + 1 where app_id = $1 and component = 'left-pad'`, [appId]);

    const {body} = await checkNow(appId);

    expect(body.stillOpen.map((open: {name: string}) => open.name)).toEqual(['quill-forms']);
  }, 60_000);

  it('when the notices cannot be updated, the answer says so and never says there is nothing to do', async () => {
    repositoryNowHas({lock: lockfile({'left-pad': '1.3.0'})});
    const appId = await linkedApp();
    await t.client.exec(`
      create function notices_down() returns trigger language plpgsql as $$ begin raise exception 'notices down'; end $$;
      create trigger notices_down before insert on app_notice_matches for each row execute function notices_down();
    `);
    repositoryNowHas({lock: lockfile({'left-pad': '1.1.0'})});
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const {body} = await checkNow(appId);

    expect(body).toMatchObject({notices: CHECK_NOTICES.failed, stillOpen: [], refresh: {advisories: 1}});
    const view = checkResultView(body);
    expect(view).toMatchObject({status: 'warning', title: 'Checked, but the result is incomplete'});
    expect(view.sections.find((section) => section.heading === 'Not known')?.lines.join(' ')).toMatch(/notices could not be updated/);
  }, 60_000);

  it('only what this read changed is its change: a deploy report that lands during the read is not counted, nor what it resolved', async () => {
    const appId = await linkedApp();
    let isDeployed = false;
    const outside = fakeOutside({lock: lockfile({'left-pad': '1.1.0', 'quill-forms': '3.9.0'})}, {}, async (url) => {
      if (url.startsWith(GITHUB_API_URL) && !isDeployed) {
        isDeployed = true;
        const packages = [
          {ecosystem: 'npm', name: 'left-pad', version: '1.1.0'},
          {ecosystem: 'npm', name: 'quill-forms', version: '5.0.2'},
        ];
        // As the deploy report route does: the report, then its own check of what it deployed.
        const {report} = await receiveDeployReport(t.db, t.workspaceId, appId, {buildId: 'build-77', commit: 'def5678', packages});
        await checkDeployedVersions(t.db, t.workspaceId, report.id);
      }
    });
    vi.stubGlobal('fetch', outside.send);

    const answer = await checkNowService(t.db, t.workspaceId, appId, OPERATOR_ACTOR, outside.send);

    expect(answer.read).toMatchObject({status: CHECK_READ_STATUS.read, file: 'package-lock.json'});
    expect(answer.changes).toEqual([]);
    expect(answer.resolved.map((notice) => notice.component)).not.toContain('quill-forms');
  }, 60_000);

  it('while production deploys say what runs, the read changes no version; the answer names the deploy, the other versions it found (not packages the file lacks), and where the versions it did not give came from', async () => {
    const appId = await linkedApp();
    const packages = [
      {ecosystem: 'npm', name: 'left-pad', version: '1.1.0'},
      {ecosystem: 'npm', name: 'quill-forms', version: '5.0.2'},
      // Another deploy component's package: the repository's file does not list it, and that is no removal.
      {ecosystem: 'npm', name: 'react', version: '19.2.0'},
    ];
    await receiveDeployReport(t.db, t.workspaceId, appId, {buildId: 'build-9', commit: 'abc1234', packages});
    repositoryNowHas({lock: lockfile({'left-pad': '1.3.0', 'quill-forms': '5.0.2'})});

    const {body} = await checkNow(appId);

    expect(body).toMatchObject({read: {status: CHECK_READ_STATUS.read}, changes: [], productionDeploy: {buildId: 'build-9'}});
    expect(body.notApplied).toEqual([{kind: CHANGE_KIND.packageChanged, name: 'left-pad', from: '1.1.0', to: '1.3.0'}]);
    // quill-forms 5.0.2 is what the read gave; react 19.2.0 came from the deploy, left-pad 1.1.0 from the first read.
    expect(body.storedVersions).toEqual([
      {origin: STORED_VERSIONS_ORIGIN.deployReport, packages: 1, at: expect.any(String)},
      {origin: STORED_VERSIONS_ORIGIN.repository, packages: 1, at: expect.any(String)},
    ]);
    expect(checkResultView(body).sections[0].lines.find((line) => line.startsWith('Versions come from'))).toMatch(/^Versions come from production deploys \(latest build build-9, .+\)\. The repository read found these differences, which will show once deployed:$/);
  }, 60_000);

  it('a repository unlinked while it is being read keeps its name in the answer, which says the link changed during the check', async () => {
    const appId = await linkedApp();
    const outside = fakeOutside({lock: lockfile({'left-pad': '1.3.0'})}, {}, async () => {
      await t.db.delete(appRepositories).where(eq(appRepositories.appId, appId));
    });
    vi.stubGlobal('fetch', outside.send);

    const answer = await checkNowService(t.db, t.workspaceId, appId, OPERATOR_ACTOR, outside.send);

    expect(answer.read).toMatchObject({status: CHECK_READ_STATUS.failed, provider: 'github', repository: 'octo-org/portal'});
    expect(answer.read.error).toMatch(/link changed during the check/);
    expect(answer.changes).toEqual([]);
  }, 60_000);

  it('a read that uses up the time still answers: what it changed is reported, and the packages it left no time to check are counted', async () => {
    const appId = await linkedApp();
    const realNow = Date.now.bind(Date);
    const outside = fakeOutside({lock: lockfile({'left-pad': '1.3.0', 'quill-forms': '3.9.0'})}, {}, async (url) => {
      // [155] The read's last call: its production deployments, after [132] package.json and each lockfile.
      if (url.includes('/deployments?')) {
        vi.spyOn(Date, 'now').mockImplementation(() => realNow() + CHECK_NOW_DEADLINE_MS + 1);
      }
    });
    vi.stubGlobal('fetch', outside.send);

    const answer = asJson(await checkNowService(t.db, t.workspaceId, appId, OPERATOR_ACTOR, outside.send));

    expect(answer.changes).toEqual([{kind: CHANGE_KIND.packageChanged, name: 'left-pad', from: '1.1.0', to: '1.3.0'}]);
    expect(answer).toMatchObject({notChecked: 2, notices: CHECK_NOTICES.notChecked, refresh: {checked: 0}});
    expect(outside.urls.filter((url) => !url.startsWith(GITHUB_API_URL))).toEqual([]);
    expect(checkResultView(answer).sections.find((section) => section.heading === 'Not known')?.lines).toEqual([
      '2 packages not checked: Check now ran out of time, or the version changed while it checked. Check now again to check them.',
      'The notices were not checked: Check now ran out of time before the check, so what was resolved and what is still open may be out of date.',
    ]);
  }, 60_000);

  it.each([
    ['a package npm does not know', lockfile({'left-pad': '1.3.0', 'flatmap-streamx': '0.1.1'}), {notFound: 1}],
    ['a version that is not exact', JSON.stringify({lockfileVersion: 3, packages: {'': {dependencies: {'left-pad': 'latest'}}}}), {invalidVersion: 1}],
  ])('OSV is never asked about %s, so its advisories are not known and the answer is never green "nothing to do"', async (_, lock, counts) => {
    // Unpublished from npm for malware: OSV knows an advisory for that exact version, but is never asked.
    repositoryNowHas({lock}, {advisories: {'flatmap-streamx@0.1.1': [{id: 'MAL-2026-0001', severity: 'CRITICAL', summary: 'malicious code'}]}});
    const appId = await linkedApp();

    const {body} = await checkNow(appId);

    expect(body).toMatchObject({read: {status: CHECK_READ_STATUS.read}, refresh: counts, notChecked: 0, stillOpen: []});
    expect(checkResultView(asJson(body))).toMatchObject({status: 'warning', title: 'Checked, but the result is incomplete'});
  }, 60_000);

  it('another environment\'s deploy report changes nothing, so it neither dates nor attributes a stored version', async () => {
    const deployed = await newApp('Harbour Bookings');
    const deployedAt = new Date('2026-12-01T09:00:00Z');
    await receiveDeployReport(t.db, t.workspaceId, deployed, {buildId: 'build-1', commit: 'abc1234', packages: [{ecosystem: 'npm', name: 'left-pad', version: '1.1.0'}]}, {now: deployedAt});
    // Staging runs a newer build; production, and the register, stay on 1.1.0.
    const staging = {buildId: 'build-2', environment: APP_ENVIRONMENT.staging, commit: 'def5678', packages: [{ecosystem: 'npm', name: 'left-pad', version: '1.3.0'}]};
    await receiveDeployReport(t.db, t.workspaceId, deployed, staging, {now: new Date('2026-12-02T09:00:00Z')});
    const byHand = await newApp('Contoso Rota');
    await receiveDeployReport(t.db, t.workspaceId, byHand, {...staging, packages: [{ecosystem: 'npm', name: 'quill-forms', version: '5.0.2'}]});
    expect((await api('POST', `/api/apps/${byHand}/dependencies`, {name: 'quill-forms', currentVersion: '5.0.2'})).status).toBe(201);

    expect((await checkNow(deployed)).body.storedVersions).toEqual([{origin: STORED_VERSIONS_ORIGIN.deployReport, packages: 1, at: deployedAt.toISOString()}]);
    expect((await checkNow(byHand)).body.storedVersions).toEqual([{origin: STORED_VERSIONS_ORIGIN.unknown, packages: 1, at: null}]);
  }, 60_000);

  it('an answer dropped because another write moved the package on during the check counts as not checked, and what that write closed is not this check\'s Resolved', async () => {
    const appId = await linkedApp();
    let isMoved = false;
    // While OSV is being asked, another writer (the nightly read, a file import) moves both packages on.
    const outside = fakeOutside({lock: lockfile({'left-pad': '1.1.0', 'quill-forms': '3.9.0'})}, {}, async (url) => {
      if (url.includes('querybatch') && !isMoved) {
        isMoved = true;
        await importDependencies(t.db, t.workspaceId, appId, lockfile({'left-pad': '1.3.0', 'quill-forms': '5.0.2'}));
      }
    });
    vi.stubGlobal('fetch', outside.send);

    const answer = asJson(await checkNowService(t.db, t.workspaceId, appId, OPERATOR_ACTOR, outside.send));

    const rows = await t.db.select({name: appDependencies.name, version: appDependencies.currentVersion, checkedAt: appDependencies.checkedAt}).from(appDependencies).where(eq(appDependencies.appId, appId));
    expect(rows.sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      {name: 'left-pad', version: '1.3.0', checkedAt: null},
      {name: 'quill-forms', version: '5.0.2', checkedAt: null},
    ]);
    expect(answer).toMatchObject({changes: [], notChecked: 2, resolved: []});
    expect(checkResultView(answer)).toMatchObject({status: 'warning', title: 'Checked, but the result is incomplete'});
  }, 60_000);

  it('[130] edge: an indirect package with a notice open is still open, its notice closing is resolved, and one OSV did not answer leaves the answer incomplete: never "nothing to do" while either is so', async () => {
    const WORDWRAP_ADVISORY: FakeAdvisory = {id: 'GHSA-ww00-0003-0003', severity: 'CRITICAL', summary: 'wordwrap wraps forever'};
    const advisories = {'wordwrap@0.0.2': [WORDWRAP_ADVISORY]};
    // left-pad brings in wordwrap: an indirect package, read from the same lockfile.
    const withIndirect = (wordwrap: string) =>
      JSON.stringify({
        lockfileVersion: 3,
        packages: {
          '': {dependencies: {'left-pad': '^1.3.0'}},
          'node_modules/left-pad': {version: '1.3.0', dependencies: {wordwrap: `^${wordwrap}`}},
          'node_modules/wordwrap': {version: wordwrap},
        },
      });
    const appId = await linkedApp();
    repositoryNowHas({lock: withIndirect('0.0.2')}, {advisories});

    const atRisk = asJson((await checkNow(appId)).body);

    expect(atRisk.stillOpen).toEqual([{name: 'wordwrap', currentVersion: '0.0.2', isIndirect: true, sourceHost: null, notices: [expect.objectContaining({externalId: WORDWRAP_ADVISORY.id, severity: 'critical'})]}]);
    expect(checkResultView(atRisk)).toMatchObject({status: 'warning', title: 'Checked: 1 package still at risk'});

    // The fix lands, but OSV does not answer for the indirect packages: the notice closes, and what is not known is said.
    const outside = fakeOutside({lock: withIndirect('0.0.3')}, {advisories});
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).startsWith(OSV_API_URL) && String(init?.body).includes('wordwrap') ? Response.json({error: 'unavailable'}, {status: 503}) : outside.send(input, init),
    );
    const fixed = asJson((await checkNow(appId)).body);

    expect(fixed.resolved).toEqual([expect.objectContaining({component: 'wordwrap', externalId: WORDWRAP_ADVISORY.id})]);
    expect(fixed).toMatchObject({stillOpen: [], indirectNotKnown: 1, notChecked: 0});
    expect(checkResultView(fixed)).toMatchObject({status: 'warning', title: 'Checked, but the result is incomplete'});
  }, 60_000);

  it('[130] edge: when Check now runs out of time before OSV answers for the indirect packages, they count as not known and it never says "nothing to do"', async () => {
    const WORDWRAP_ADVISORY: FakeAdvisory = {id: 'GHSA-ww00-0003-0003', severity: 'CRITICAL', summary: 'wordwrap wraps forever'};
    const lock = JSON.stringify({
      lockfileVersion: 3,
      packages: {'': {dependencies: {'left-pad': '^1.3.0'}}, 'node_modules/left-pad': {version: '1.3.0', dependencies: {wordwrap: '^0.0.2'}}, 'node_modules/wordwrap': {version: '0.0.2'}},
    });
    repo = {lock};
    vi.stubGlobal('fetch', fakeOutside(repo).send);
    const appId = await linkedApp();
    // A first Check now: wordwrap 0.0.2 is clean, and OSV answered for it.
    expect(checkResultView(asJson((await checkNow(appId)).body))).toMatchObject({status: 'success', title: 'Checked: nothing to do'});

    // OSV now lists a Critical on it, but answers the indirect batch slowly: the check's time runs out while it waits.
    const realNow = Date.now.bind(Date);
    const outside = fakeOutside(repo, {advisories: {'wordwrap@0.0.2': [WORDWRAP_ADVISORY]}}, async (url) => {
      // [132] The read's last file: the lockfile choice asks for package.json and each lockfile.
      if (url.includes(`/contents/${MANIFEST_READ_ORDER.at(-1)}`)) {
        vi.spyOn(Date, 'now').mockImplementation(() => realNow() + CHECK_NOW_DEADLINE_MS - 3_000);
      }
    });
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).startsWith(OSV_API_URL) && String(init?.body).includes('wordwrap')) {
        await new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal?.reason)));
      }
      return outside.send(input, init);
    });

    const answer = asJson(await checkNowService(t.db, t.workspaceId, appId, OPERATOR_ACTOR, (input, init) => fetch(input, init)));

    expect(answer).toMatchObject({notChecked: 0, indirectNotKnown: 1, stillOpen: []});
    expect(checkResultView(answer)).toMatchObject({status: 'warning', title: 'Checked, but the result is incomplete'});
  }, 60_000);

  it('[130] review: an indirect package whose reported version is not exact cannot be asked about, so Check now never says "nothing to do"', async () => {
    const appId = await newApp('Harbour Bookings');
    const {report} = await receiveDeployReport(t.db, t.workspaceId, appId, {
      buildId: 'build-801',
      environment: APP_ENVIRONMENT.production,
      commit: '9f2c4e1',
      packages: [{ecosystem: 'npm', name: 'left-pad', version: '1.3.0'}],
      // A hand-written report: lockfiles and the deploy action always send exact versions.
      indirectPackages: [{ecosystem: 'npm', name: 'wordwrap', version: '^0.0.2', via: ['left-pad'], viaCount: 1}],
    });
    await checkDeployedVersions(t.db, t.workspaceId, report.id);

    const answer = asJson(await checkNowService(t.db, t.workspaceId, appId, OPERATOR_ACTOR, fakeOutside({}).send));

    expect(answer.indirectNotKnown).toBe(1);
    expect(checkResultView(answer).title).not.toMatch(/nothing to do/);
  }, 60_000);

  it('[130] edge: a name that is both a direct package and an indirect one at another version is told apart by the notice\'s version: the indirect one is still open as indirect', async () => {
    const DEBUG_ADVISORY: FakeAdvisory = {id: 'GHSA-dbug-2222-bbbb', severity: 'HIGH', summary: 'ReDoS in debug'};
    // The app uses debug 4.3.4 itself, and left-pad brings in debug 2.6.9.
    const lock = JSON.stringify({
      lockfileVersion: 3,
      packages: {
        '': {dependencies: {'left-pad': '^1.3.0', debug: '^4.3.4'}},
        'node_modules/debug': {version: '4.3.4'},
        'node_modules/left-pad': {version: '1.3.0', dependencies: {debug: '^2.6.9'}},
        'node_modules/left-pad/node_modules/debug': {version: '2.6.9'},
      },
    });
    const appId = await linkedApp();
    repositoryNowHas({lock}, {latest: {'left-pad': '1.3.0', debug: '4.3.4'}, advisories: {'debug@2.6.9': [DEBUG_ADVISORY]}});

    const answer = asJson((await checkNow(appId)).body);

    expect(answer.stillOpen).toEqual([{name: 'debug', currentVersion: '2.6.9', isIndirect: true, sourceHost: null, notices: [expect.objectContaining({externalId: DEBUG_ADVISORY.id})]}]);
    expect(checkResultView(answer).sections.find((section) => section.heading === 'Still open')?.lines).toEqual([
      'debug 2.6.9 (indirect): GHSA-dbug-2222-bbbb. Update the package that brings it in to a version that brings in a fixed one, mark it Not affected, or record why the risk is accepted.',
    ]);
  }, 60_000);

  it('security: another workspace cannot check, read or learn about this app, and a key limited to dependencies is refused', async () => {
    const appId = await linkedApp();
    const workspaceB = newId();
    await t.db.insert(workspaces).values({id: workspaceB, name: 'Fabrikam', slug: 'fabrikam'});
    const keyB = (await createApiKey(t.db, workspaceB, 'B script')).key;
    const limited = (await createApiKey(t.db, t.workspaceId, 'Pipeline', {scopes: [API_KEY_SCOPE.dependenciesRead, API_KEY_SCOPE.dependenciesWrite]})).key;
    const outside = repositoryNowHas({lock: lockfile({'left-pad': '1.3.0'})});

    expect((await callApi(keyB, 'POST', `/api/apps/${appId}/dependencies/refresh`)).status).toBe(404);
    expect((await callApi(limited, 'POST', `/api/apps/${appId}/dependencies/refresh`)).status).toBe(403);
    expect(outside.urls).toEqual([]);
    const versions = await t.db.select({version: appDependencies.currentVersion}).from(appDependencies).where(eq(appDependencies.appId, appId));
    expect(versions.map((row) => row.version).sort()).toEqual(['1.1.0', '3.9.0']);
  }, 60_000);

  it('[143] AC1: saving a Code link a connected token can read links it, and Check now links one and reads it straight away', async () => {
    const credential = (await api('POST', '/api/settings/source-credentials', {label: 'Read-only', token: TOKEN})).body.credential;
    const owner = (await api('POST', '/api/people', {name: 'Avery Owner', email: 'avery-143@example.test'})).body.person;
    const codeLink = 'https://github.com/octo-org/portal';
    const linkedRepository = async (appId: string) => (await api('GET', `/api/apps/${appId}/repository`)).body.repository;
    const saved = await newApp('Northwind Portal');
    expect((await api('PATCH', `/api/apps/${saved}`, {repositoryUrl: codeLink})).status).toBe(200);
    // The link is made after the save has answered (the next test), so it is waited for.
    await vi.waitFor(async () => expect(await linkedRepository(saved)).toMatchObject({owner: 'octo-org', name: 'portal', credentialId: credential.id}), {timeout: 10_000});

    // GitHub refuses the token when the app is created, so nothing is linked until Check now.
    const refused = repositoryNowHas({status: 401});
    const created = (await api('POST', '/api/apps', {name: 'Harbour Portal', kind: APP_KIND.inHouse, ownerId: owner.id, repositoryUrl: codeLink})).body.app.id as string;
    await vi.waitFor(() => expect(githubCalls(refused)).toEqual([REPO]), {timeout: 10_000});
    expect(await linkedRepository(created)).toBeNull();
    repositoryNowHas({lock: lockfile({'left-pad': '1.3.0'})});

    const {body} = await checkNow(created);

    expect(body.read).toMatchObject({status: CHECK_READ_STATUS.read, repository: 'octo-org/portal', file: 'package-lock.json'});
    expect(body.changes).toEqual([{kind: CHANGE_KIND.packageAdded, name: 'left-pad', from: null, to: '1.3.0'}]);
  }, 60_000);

  it('[143] saving an application answers without waiting on the code host: its Code link is linked after the answer, once GitHub answers', async () => {
    await api('POST', '/api/settings/source-credentials', {label: 'Read-only', token: TOKEN});
    const appId = await newApp('Northwind Portal');
    const outside = fakeOutside({lock: lockfile({'left-pad': '1.3.0'})});
    let answer!: () => void;
    const githubAnswers = new Promise<void>((resolve) => (answer = resolve));
    // GitHub does not answer until the test says so; a save that waited on it would never answer.
    const send = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).startsWith(GITHUB_API_URL)) await githubAnswers;
      return outside.send(input, init);
    });
    vi.stubGlobal('fetch', send);

    const saved = await api('PATCH', `/api/apps/${appId}`, {repositoryUrl: 'https://github.com/octo-org/portal'});

    expect(saved.status).toBe(200);
    await vi.waitFor(() => expect(send).toHaveBeenCalledWith(REPO, expect.anything()), {timeout: 10_000});
    expect((await api('GET', `/api/apps/${appId}/repository`)).body.repository).toBeNull();
    answer();
    await vi.waitFor(async () => expect((await api('GET', `/api/apps/${appId}/repository`)).body.repository).toMatchObject({owner: 'octo-org', name: 'portal'}), {timeout: 10_000});
  }, 60_000);

  it("[143] AC1: connecting a token links an existing application's Code link it can read, with no save and no Check now", async () => {
    const appId = await newApp('Northwind Portal');
    // Its Code link was there before any token: written straight to the table, so no save's follow-up runs.
    await t.db.update(apps).set({repositoryUrl: 'https://github.com/octo-org/portal'}).where(eq(apps.id, appId));

    const credential = (await api('POST', '/api/settings/source-credentials', {label: 'Read-only', token: TOKEN})).body.credential;

    await vi.waitFor(async () => expect((await api('GET', `/api/apps/${appId}/repository`)).body.repository).toMatchObject({owner: 'octo-org', name: 'portal', credentialId: credential.id}), {timeout: 10_000});
  }, 60_000);

  it('[143] connecting a token answers without waiting on the code host: the Code links are linked after the answer, once GitHub answers', async () => {
    const appId = await newApp('Northwind Portal');
    await t.db.update(apps).set({repositoryUrl: 'https://github.com/octo-org/portal'}).where(eq(apps.id, appId));
    const outside = fakeOutside({lock: lockfile({'left-pad': '1.3.0'})});
    let answer!: () => void;
    const githubAnswers = new Promise<void>((resolve) => (answer = resolve));
    // GitHub does not answer until the test says so; a save that waited on it would never answer.
    const send = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).startsWith(GITHUB_API_URL)) await githubAnswers;
      return outside.send(input, init);
    });
    vi.stubGlobal('fetch', send);

    const saved = await api('POST', '/api/settings/source-credentials', {label: 'Read-only', token: TOKEN});

    expect(saved.status).toBe(201);
    await vi.waitFor(() => expect(send).toHaveBeenCalledWith(REPO, expect.anything()), {timeout: 10_000});
    expect((await api('GET', `/api/apps/${appId}/repository`)).body.repository).toBeNull();
    answer();
    await vi.waitFor(async () => expect((await api('GET', `/api/apps/${appId}/repository`)).body.repository).toMatchObject({owner: 'octo-org', name: 'portal'}), {timeout: 10_000});
  }, 60_000);

  it("[143] review: rotating a token links an existing application's Code link it can read, as connecting one does", async () => {
    const appId = await newApp('Northwind Portal');
    await t.db.update(apps).set({repositoryUrl: 'https://github.com/octo-org/portal'}).where(eq(apps.id, appId));
    // GitHub refuses the token as first connected, so nothing is linked until its secret is replaced.
    const refused = repositoryNowHas({status: 401});
    const credential = (await api('POST', '/api/settings/source-credentials', {label: 'Read-only', token: TOKEN})).body.credential;
    await vi.waitFor(() => expect(githubCalls(refused)).toEqual([REPO]), {timeout: 10_000});
    repositoryNowHas({lock: lockfile({'left-pad': '1.3.0'})});

    expect((await api('POST', `/api/settings/source-credentials/${credential.id}/rotate`, {token: TOKEN})).status).toBe(200);

    await vi.waitFor(async () => expect((await api('GET', `/api/apps/${appId}/repository`)).body.repository).toMatchObject({owner: 'octo-org', name: 'portal', credentialId: credential.id}), {timeout: 10_000});
  }, 60_000);

  it("[143] review: a CSV import links the imported applications' Code links after it answers, as a save does", async () => {
    const credential = (await api('POST', '/api/settings/source-credentials', {label: 'Read-only', token: TOKEN})).body.credential;
    const file = ['name,kind,owner_name,owner_email,repository_url', 'Northwind Portal,in_house,Avery Owner,avery-143@example.test,https://github.com/octo-org/portal', 'Ledgerline,in_house,Avery Owner,avery-143@example.test,'].join('\n');
    const csv = (url: string) => callApi(key, 'POST', url, {body: file, headers: {'content-type': CSV_CONTENT_TYPE}});
    const dryRun = await csv('/api/apps/import/dry-run');

    expect((await csv(`/api/apps/import?planHash=${dryRun.body.plan.planHash}`)).status).toBe(200);
    const imported = (await api('GET', '/api/apps')).body.apps as {id: string; name: string}[];
    const portal = imported.find((app) => app.name === 'Northwind Portal')!.id;
    await vi.waitFor(async () => expect((await api('GET', `/api/apps/${portal}/repository`)).body.repository).toMatchObject({owner: 'octo-org', name: 'portal', credentialId: credential.id}), {timeout: 10_000});
  }, 60_000);
});
