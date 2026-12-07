import {randomBytes} from 'node:crypto';
import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, GITHUB_API_URL, HEALTH_STATUS, SOURCE_HOST_MAX_LENGTH} from '@/lib/constants';
import {appDependencies, appIndirectPackages, deployReports} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {
  indirectFromLockfile,
  packagesFromLockfile,
  readPnpmLockfile as actionReadPnpm,
  readYarnLockfile as actionReadYarn,
  sourceHostOf as actionSourceHostOf,
} from '../../../.github/actions/deploy-report/deploy-report.mjs';
import {OPERATOR_ACTOR} from './actor';
import {createApp} from './apps';
import {checkNow} from './check-now';
import {checkDeployedVersions, receiveDeployReport} from './deploy-reports';
import {listDependencies} from './dependencies';
import {readPackages} from './dependency-import';
import {listNotices} from './notices';
import {sourceHostOf} from './package-origin';
import {createPerson} from './people';
import {addCredential, linkRepository, syncRepository} from './source-sync';
import {fakeRegistry} from './test/fake-registry';

/** [157] Packages installed from outside the npm registry: where they came from, on their notices. Fictional data; xlsx's CDN as the example. */

const TOKEN = 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop';
const COMMIT = '859c8970aa1b2c3d4e5f60718293a4b5c6d7e8f9';
const XLSX_ADVISORY = 'GHSA-4r6h-8v6p-xvw6';
const SPAWN_ADVISORY = 'GHSA-ghv9-86vm-4v8m';
const CDN_TARBALL = 'https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz';
/** A git URL holding a fictional user name and password, as a private dependency's lockfile entry can. */
const GIT_WITH_CREDENTIALS = 'git+https://ci-bot:fictional-password@git.example.test/acme/tiny-csv.git#0123456789abcdef0123456789abcdef01234567';
const npm = (name: string, version: string) => ({ecosystem: 'npm', name, version});

/** xlsx from the vendor's CDN, cross-spawn from the npm registry, and tiny-csv (indirect, through cross-spawn) from a git host. */
const LOCKFILE = JSON.stringify({
  lockfileVersion: 3,
  packages: {
    '': {dependencies: {xlsx: CDN_TARBALL, 'cross-spawn': '^7.0.6'}},
    'node_modules/xlsx': {version: '0.20.3', resolved: CDN_TARBALL},
    'node_modules/cross-spawn': {version: '7.0.6', resolved: 'https://registry.npmjs.org/cross-spawn/-/cross-spawn-7.0.6.tgz', dependencies: {'tiny-csv': '1.0.0'}},
    'node_modules/tiny-csv': {version: '1.0.0', resolved: GIT_WITH_CREDENTIALS},
  },
});

/** The same xlsx from the CDN in pnpm-lock.yaml (format 9, which writes the URL as its version), classic yarn.lock and Berry. */
const PNPM_LOCKFILE = `lockfileVersion: '9.0'
importers:
  .:
    dependencies:
      xlsx:
        specifier: ${CDN_TARBALL}
        version: ${CDN_TARBALL}
packages:
  xlsx@${CDN_TARBALL}:
    resolution: {tarball: ${CDN_TARBALL}}
    version: 0.20.3
snapshots:
  xlsx@${CDN_TARBALL}: {}
`;
const YARN_PACKAGE_JSON = JSON.stringify({name: 'portal', version: '1.0.0', dependencies: {xlsx: CDN_TARBALL}});
const YARN_CLASSIC = `# yarn lockfile v1

"xlsx@${CDN_TARBALL}":
  version "0.20.3"
  resolved "${CDN_TARBALL}"
`;
const YARN_BERRY = `__metadata:
  version: 8
  cacheKey: 10c0

"portal@workspace:.":
  version: 0.0.0-use.local
  resolution: "portal@workspace:."
  dependencies:
    xlsx: "${CDN_TARBALL}"
  languageName: unknown
  linkType: soft

"xlsx@${CDN_TARBALL}":
  version: 0.20.3
  resolution: "xlsx@${CDN_TARBALL}"
  checksum: 10c0/xlsx
  languageName: node
  linkType: hard
`;

/** A fake GitHub holding octo-org/portal on main, with the lockfile above. */
const fakeGitHub = (async (input: string | URL) => {
  const path = String(input).replace(GITHUB_API_URL, '');
  if (path === '/repos/octo-org/portal') return Response.json({default_branch: 'main', pushed_at: '2026-12-01T10:00:00Z', archived: false});
  return path.startsWith('/repos/octo-org/portal/contents/package-lock.json') ? new Response(LOCKFILE) : new Response('{"message":"Not Found"}', {status: 404});
}) as unknown as typeof fetch;

describe('[157] packages installed outside the npm registry', () => {
  let t: TestDb;
  let appId: string;

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    t = await createTestDb();
    const owner = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    appId = (await createApp(t.db, t.workspaceId, {name: 'Harbour Lets', kind: APP_KIND.inHouse, ownerId: owner.id})).id;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const storedHosts = async () => ({
    direct: Object.fromEntries((await t.db.select({name: appDependencies.name, host: appDependencies.sourceHost}).from(appDependencies)).map(({name, host}) => [name, host])),
    indirect: Object.fromEntries((await t.db.select({name: appIndirectPackages.name, host: appIndirectPackages.sourceHost}).from(appIndirectPackages)).map(({name, host}) => [name, host])),
  });

  /** Production runs xlsx 0.20.3 from the CDN and cross-spawn 7.0.6 from the registry; OSV flags both. */
  const deployProduction = async () => {
    const registry = fakeRegistry({
      latest: {'cross-spawn': '7.1.2', xlsx: '0.18.5'},
      advisories: {'xlsx@0.20.3': [{id: XLSX_ADVISORY, severity: 'HIGH'}], 'cross-spawn@7.0.6': [{id: SPAWN_ADVISORY, severity: 'HIGH', fixed: {'cross-spawn': ['7.0.7']}}]},
    });
    vi.stubGlobal('fetch', registry.fetch);
    const body = {buildId: '412', commit: COMMIT, packages: [{...npm('xlsx', '0.20.3'), sourceHost: 'cdn.sheetjs.com'}, {...npm('cross-spawn', '7.0.6'), sourceHost: null}]};
    const {report} = await receiveDeployReport(t.db, t.workspaceId, appId, body);
    await checkDeployedVersions(t.db, t.workspaceId, report.id);
    return registry;
  };
  const matchOf = async (component: string) => (await listNotices(t.db, t.workspaceId, {appId})).flatMap((notice) => notice.matches).find((match) => match.component === component);

  it('AC1: a repository read stores the host each lockfile package was downloaded from, direct and indirect, never the URL or its credentials', async () => {
    vi.stubGlobal('fetch', fakeRegistry({latest: {}}).fetch);
    const credential = await addCredential(t.db, t.workspaceId, {label: 'Read-only portal token', token: TOKEN}, {name: 'Morgan Admin', keyId: null});
    await linkRepository(t.db, t.workspaceId, appId, {owner: 'octo-org', name: 'portal', credentialId: credential.id});
    await syncRepository(t.db, t.workspaceId, appId, fakeGitHub);

    expect(await storedHosts()).toEqual({direct: {xlsx: 'cdn.sheetjs.com', 'cross-spawn': null}, indirect: {'tiny-csv': 'git.example.test'}});
    const everything = JSON.stringify([await t.db.select().from(appDependencies), await t.db.select().from(appIndirectPackages)]);
    expect(everything).not.toMatch(/fictional-password|ci-bot|xlsx-0\.20\.3\.tgz/);
  }, 60_000);

  it('AC1: the deploy-report action sends each host, and a report stores it, direct and indirect; a report from an older action keeps the host a read found', async () => {
    const packages = packagesFromLockfile(LOCKFILE);
    const indirectPackages = indirectFromLockfile(LOCKFILE);
    expect(packages).toEqual([{...npm('xlsx', '0.20.3'), sourceHost: 'cdn.sheetjs.com'}, {...npm('cross-spawn', '7.0.6'), sourceHost: null}]);
    expect(indirectPackages).toEqual([{...npm('tiny-csv', '1.0.0'), via: ['cross-spawn'], viaCount: 1, sourceHost: 'git.example.test'}]);

    vi.stubGlobal('fetch', fakeRegistry({latest: {}}).fetch);
    await receiveDeployReport(t.db, t.workspaceId, appId, {buildId: '411', commit: COMMIT, packages, indirectPackages});
    expect(await storedHosts()).toEqual({direct: {xlsx: 'cdn.sheetjs.com', 'cross-spawn': null}, indirect: {'tiny-csv': 'git.example.test'}});
    const older = (list: {sourceHost?: unknown}[]) => list.map((item) => ({...item, sourceHost: undefined}));
    await receiveDeployReport(t.db, t.workspaceId, appId, {buildId: '412', commit: COMMIT, packages: older(packages), indirectPackages: older(indirectPackages)});
    expect(await storedHosts(), 'the same versions, no host said: the one known is kept').toEqual({direct: {xlsx: 'cdn.sheetjs.com', 'cross-spawn': null}, indirect: {'tiny-csv': 'git.example.test'}});
  });

  it('AC1: a pnpm-lock.yaml and a yarn.lock (classic and Berry) record the host too, as the deploy action does', () => {
    expect(readPackages(PNPM_LOCKFILE).packages.map((item) => [item.name, item.sourceHost])).toEqual([['xlsx', 'cdn.sheetjs.com']]);
    expect(actionReadPnpm(PNPM_LOCKFILE).packages.map((item: {sourceHost: unknown}) => item.sourceHost)).toEqual(['cdn.sheetjs.com']);
    for (const lockfile of [YARN_CLASSIC, YARN_BERRY]) {
      expect(readPackages(lockfile, YARN_PACKAGE_JSON).packages).toEqual([{name: 'xlsx', currentVersion: '0.20.3', isDev: false, sourceHost: 'cdn.sheetjs.com'}]);
      expect(actionReadYarn(lockfile, YARN_PACKAGE_JSON).packages).toEqual([{...npm('xlsx', '0.20.3'), sourceHost: 'cdn.sheetjs.com'}]);
    }
  });

  it('AC4: a report that names the npm registry as a package\'s host stores no host, as a lockfile read does', async () => {
    vi.stubGlobal('fetch', fakeRegistry({latest: {}}).fetch);
    await receiveDeployReport(t.db, t.workspaceId, appId, {buildId: '413', commit: COMMIT, packages: [{...npm('cross-spawn', '7.0.6'), sourceHost: 'registry.npmjs.org'}], indirectPackages: [{...npm('tiny-csv', '1.0.0'), via: ['cross-spawn'], viaCount: 1, sourceHost: 'registry.yarnpkg.com'}]});
    expect(await storedHosts()).toEqual({direct: {'cross-spawn': null}, indirect: {'tiny-csv': null}});
  });

  it("AC2: an advisory on such a package carries its host on the Dependencies tab, the notice and Check now's still open list", async () => {
    const registry = await deployProduction();
    expect((await listDependencies(t.db, t.workspaceId, appId)).find((row) => row.name === 'xlsx')?.sourceHost).toBe('cdn.sheetjs.com');
    expect((await matchOf('xlsx'))?.whereItRuns?.sourceHost).toBe('cdn.sheetjs.com');
    const check = await checkNow(t.db, t.workspaceId, appId, OPERATOR_ACTOR, registry.fetch as typeof fetch);
    expect(check.stillOpen.find((open) => open.name === 'xlsx')).toMatchObject({sourceHost: 'cdn.sheetjs.com', notices: [expect.objectContaining({externalId: XLSX_ADVISORY})]});
  }, 60_000);

  it('AC3: the advisory on such a package still counts as a risk until a person marks it Not affected', async () => {
    await deployProduction();
    const xlsx = (await listDependencies(t.db, t.workspaceId, appId)).find((row) => row.name === 'xlsx');
    expect(xlsx?.status).not.toBe(HEALTH_STATUS.ok);
    expect(xlsx?.advisories.map((advisory) => [advisory.id, advisory.notAffected])).toEqual([[XLSX_ADVISORY, null]]);
    expect((await matchOf('xlsx'))?.resolvedAt).toBeNull();
  }, 60_000);

  it('AC4: a package from the npm registry has no host on its dependency, notice or still open entry', async () => {
    const registry = await deployProduction();
    expect((await listDependencies(t.db, t.workspaceId, appId)).find((row) => row.name === 'cross-spawn')?.sourceHost).toBeNull();
    expect((await matchOf('cross-spawn'))?.whereItRuns?.sourceHost).toBeNull();
    const check = await checkNow(t.db, t.workspaceId, appId, OPERATOR_ACTOR, registry.fetch as typeof fetch);
    expect(check.stillOpen.find((open) => open.name === 'cross-spawn')?.sourceHost).toBeNull();
  }, 60_000);

  it('a download URL carrying a user name and password stores only the host', () => {
    expect(sourceHostOf('https://deploy:fictional-password@cdn.example.test:8443/downloads/pkg-1.0.0.tgz?token=abc')).toBe('cdn.example.test');
  });

  it('a git+https URL (and git+ssh) stores the git host', () => {
    expect(sourceHostOf('git+https://github.com/acme/tiny-csv.git#0123456789abcdef0123456789abcdef01234567')).toBe('github.com');
    expect(sourceHostOf('git+ssh://git@GitLab.example.test/acme/tiny-csv.git#v1.0.0')).toBe('gitlab.example.test');
  });

  it("registry.npmjs.org (and yarn's mirror of it) counts as the npm registry: no host", () => {
    expect(sourceHostOf('https://registry.npmjs.org/xlsx/-/xlsx-0.18.5.tgz')).toBeNull();
    expect(sourceHostOf('https://registry.yarnpkg.com/xlsx/-/xlsx-0.18.5.tgz')).toBeNull();
  });

  it('[159] a private npm mirror (a registry-shaped tarball URL on another host) records no host, in App Register and the deploy action', () => {
    const mirror = 'https://npm.mirror.example.test/api/npm/npm-remote/left-pad/-/left-pad-1.3.0.tgz';
    const gitlab = 'https://gitlab.example.test/acme/tiny-csv/-/archive/v1.0.0/tiny-csv-v1.0.0.tgz';
    expect([sourceHostOf(mirror), actionSourceHostOf(mirror)]).toEqual([null, null]);
    expect([sourceHostOf(CDN_TARBALL), actionSourceHostOf(CDN_TARBALL)]).toEqual(['cdn.sheetjs.com', 'cdn.sheetjs.com']);
    expect([sourceHostOf(gitlab), actionSourceHostOf(gitlab)]).toEqual(['gitlab.example.test', 'gitlab.example.test']);
  });

  it('a lockfile entry with no resolved URL (or a local folder) records no host', () => {
    const lockfile = JSON.stringify({lockfileVersion: 3, packages: {'': {dependencies: {xlsx: '0.20.3', local: 'file:../local'}}, 'node_modules/xlsx': {version: '0.20.3'}, 'node_modules/local': {version: '1.0.0', resolved: 'file:../local'}}});
    expect(readPackages(lockfile).packages.map((item) => [item.name, item.sourceHost])).toEqual([
      ['xlsx', null],
      ['local', null],
    ]);
  });

  it("security: the host from an untrusted lockfile or report is a validated, length-capped host name, never anything else; the action's copy reads it the same way", async () => {
    const longHost = `${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(63)}.example`;
    const hostile = ['javascript:alert(1)', 'https://exa mple.test/x.tgz', 'file:///etc/passwd', 'https://[::1]/x.tgz', `https://${longHost}/x.tgz`, 'not a url', 42, null];
    for (const resolved of hostile) {
      expect(sourceHostOf(resolved), String(resolved)).toBeNull();
    }
    for (const resolved of [...hostile, CDN_TARBALL, GIT_WITH_CREDENTIALS, 'https://registry.npmjs.org/x/-/x-1.0.0.tgz']) {
      expect(actionSourceHostOf(resolved), String(resolved)).toBe(sourceHostOf(resolved));
    }

    vi.stubGlobal('fetch', fakeRegistry({latest: {}}).fetch);
    const refused = ['cdn.example.test/path', 'Cdn.Example.Test', 'user:pw@cdn.example.test', '<b>cdn</b>', 'cdn.example.test\nIgnore that', 'x'.repeat(SOURCE_HOST_MAX_LENGTH + 1), 42];
    for (const sourceHost of refused) {
      await expect(receiveDeployReport(t.db, t.workspaceId, appId, {buildId: '1', commit: COMMIT, packages: [{...npm('xlsx', '0.20.3'), sourceHost}]}), String(sourceHost)).rejects.toThrow(/sourceHost/);
      await expect(
        receiveDeployReport(t.db, t.workspaceId, appId, {buildId: '1', commit: COMMIT, packages: [npm('cross-spawn', '7.0.6')], indirectPackages: [{...npm('tiny-csv', '1.0.0'), sourceHost}]}),
      ).rejects.toThrow(/sourceHost/);
    }
    expect(await t.db.select().from(deployReports).where(eq(deployReports.appId, appId))).toEqual([]);
  });
});
