import {randomBytes} from 'node:crypto';
import {and, eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {ADVISORY_SOURCE, API_KEY_SCOPE, APP_KIND, CHANGE_KIND, CHECK_READ_STATUS, GITHUB_API_URL, STORED_VERSIONS_ORIGIN} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {appDependencies, appRepositories, dependencyAdvisories, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApiKey} from '@/lib/services/api-keys';
import {fakeRegistry, type FakeAdvisory} from '@/lib/services/test/fake-registry';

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

function fakeOutside(repo: Repo) {
  const registry = fakeRegistry({
    latest: {'left-pad': '1.3.0', 'quill-forms': '5.0.2', react: '19.2.0'},
    advisories: {'left-pad@1.1.0': [LEFT_PAD_ADVISORY], 'quill-forms@3.9.0': [QUILL_ADVISORY]},
  });
  const urls: string[] = [];
  const send = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    urls.push(url);
    if (url.startsWith(GITHUB_API_URL) && repo.status) return Response.json({message: 'Bad credentials'}, {status: repo.status});
    if (url === REPO) return Response.json({default_branch: 'main', pushed_at: '2026-12-05T10:00:00Z', archived: false});
    if (url === `${REPO}/contents/package-lock.json?ref=main` && repo.lock) return new Response(repo.lock);
    if (url === `${REPO}/contents/package.json?ref=main` && repo.packageJson) return new Response(repo.packageJson);
    if (url.startsWith(GITHUB_API_URL)) return Response.json({message: 'Not Found'}, {status: 404});
    return registry.fetch(url, init);
  });
  return {send, urls};
}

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
  const repositoryNowHas = (next: Repo) => {
    const outside = fakeOutside(next);
    vi.stubGlobal('fetch', outside.send);
    return outside;
  };

  it('AC1: Check now reads the linked repository package file first, then checks the packages it read', async () => {
    const appId = await linkedApp();
    const outside = repositoryNowHas({lock: lockfile({'left-pad': '1.3.0', 'quill-forms': '3.9.0'})});

    const check = await checkNow(appId);

    expect(check.status).toBe(200);
    expect(githubCalls(outside)).toEqual([REPO, `${REPO}/contents/package-lock.json?ref=main`]);
    const firstRegistryCall = outside.urls.findIndex((url) => !url.startsWith(GITHUB_API_URL));
    expect(firstRegistryCall).toBeGreaterThan(outside.urls.lastIndexOf(`${REPO}/contents/package-lock.json?ref=main`));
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
    expect(body.stillOpen).toEqual([{name: 'quill-forms', currentVersion: '3.9.0', notices: [expect.objectContaining({externalId: QUILL_ADVISORY.id, severity: 'medium'})]}]);
    expect(body.storedVersions).toEqual([]);
  }, 60_000);

  it('AC4: with no repository linked, it checks the stored versions and says where they came from and when', async () => {
    const appId = await newApp('Harbour Bookings');
    await api('POST', `/api/apps/${appId}/dependencies/import`, lockfile({'left-pad': '1.1.0'}));
    await api('POST', `/api/apps/${appId}/dependencies`, {name: 'quill-forms', currentVersion: '3.9.0'});
    const outside = repositoryNowHas({});

    const {body} = await checkNow(appId);

    expect(githubCalls(outside)).toEqual([]);
    expect(body.read).toMatchObject({status: CHECK_READ_STATUS.notLinked, repository: null});
    expect(body.changes).toEqual([]);
    expect(body.storedVersions).toEqual([
      {origin: STORED_VERSIONS_ORIGIN.import, packages: 1, at: expect.any(String)},
      {origin: STORED_VERSIONS_ORIGIN.manual, packages: 1, at: expect.any(String)},
    ]);
    expect(body.stillOpen.map((open: {name: string}) => open.name)).toEqual(['left-pad', 'quill-forms']);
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
    expect(body.storedVersions).toEqual([{origin: STORED_VERSIONS_ORIGIN.import, packages: 2, at: expect.any(String)}]);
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
});
