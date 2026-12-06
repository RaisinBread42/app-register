import {randomBytes} from 'node:crypto';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, AZURE_DEVOPS_URL, GITHUB_API_URL, GITHUB_DEPLOY_READ, MANIFEST_READ_ORDER, SOURCE_PROVIDER} from '@/lib/constants';
import {appDependencies, deployReports} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import type {DependencyCheck} from '@/lib/ui/api-client';
import {checkResultView} from '@/lib/ui/dependency-check';
import {OPERATOR_ACTOR} from './actor';
import {createApp} from './apps';
import {checkNow} from './check-now';
import {createPerson} from './people';
import {addCredential, linkRepository, syncAllRepositories, syncRepositoryReporting} from './source-sync';

/**
 * [155] Production deploys read from GitHub deployments, with no CI step, against a fake GitHub API answering by path.
 * Fictional repositories, commits and people only.
 */

const TOKEN = 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop';
const ACTOR = {name: 'Morgan Admin', keyId: null};
const REPO = '/repos/octo-org/portal';
const DEPLOYED = '4c1d9e0a7b3f5e2d8c6a1b0f9e8d7c6b5a4f3e2d';
const OLDER = '9a8b7c6d5e4f30211203f4e5d6c7b8a990817263';
const lockfile = (react: string, extra: Record<string, string> = {}) =>
  JSON.stringify({
    lockfileVersion: 3,
    packages: {
      '': {dependencies: {react: `^${react}`, ...Object.fromEntries(Object.keys(extra).map((name) => [name, `^${extra[name]}`]))}, devDependencies: {vitest: '^3.2.0'}},
      'node_modules/react': {version: react},
      'node_modules/vitest': {version: '3.2.4', dev: true},
      ...Object.fromEntries(Object.entries(extra).map(([name, version]) => [`node_modules/${name}`, {version}])),
    },
  });
/** On the default branch: react moved on and zod is new since the last production deploy. */
const MAIN_LOCK = lockfile('19.1.0', {zod: '3.24.1'});
const DEPLOYED_LOCK = lockfile('19.0.0');

type Deployment = {id: unknown; sha: unknown; ref?: unknown; environment?: string; production_environment?: boolean; created_at?: string; state: string};

const deployment = (fields: Partial<Deployment> & Pick<Deployment, 'id' | 'state'>): Deployment => ({
  sha: DEPLOYED,
  ref: 'main',
  environment: 'Production',
  production_environment: true,
  created_at: '2026-12-04T16:20:00Z',
  ...fields,
});

/**
 * A fake GitHub: the repository, its files on main and at each commit, and its deployments (newest first) with each
 * one's latest status. `deployments` as a number: GitHub answers the deployments call with that status, and [156] these
 * `headers`. Every call is recorded.
 */
function fakeGitHub(options: {deployments?: Deployment[] | number; headers?: Record<string, string>; filesAt?: Record<string, Record<string, string>>} = {}) {
  const calls: string[] = [];
  const filesAt: Record<string, Record<string, string>> = {main: {'package-lock.json': MAIN_LOCK}, [DEPLOYED]: {'package-lock.json': DEPLOYED_LOCK}, ...options.filesAt};
  const deployments = options.deployments ?? [deployment({id: 9002, state: 'success'})];
  const send = vi.fn(async (input: string | URL) => {
    const path = String(input).replace(GITHUB_API_URL, '');
    calls.push(path);
    if (path === REPO) return Response.json({default_branch: 'main', pushed_at: '2026-12-05T10:00:00Z', archived: false});
    if (path === `${REPO}/deployments?per_page=100`) {
      return typeof deployments === 'number'
        ? new Response('{"message":"Resource not accessible by personal access token"}', {status: deployments, headers: options.headers})
        : Response.json(deployments.map((listed) => ({...listed, state: undefined, creator: {login: 'avery-fictional', id: 4242}})));
    }
    const status = /^\/repos\/octo-org\/portal\/deployments\/(\d+)\/statuses\?per_page=1$/.exec(path)?.[1];
    if (status && Array.isArray(deployments)) {
      const listed = deployments.find((item) => String(item.id) === status);
      return Response.json(listed ? [{state: listed.state, creator: {login: 'avery-fictional'}}] : []);
    }
    const [, file, ref] = /^\/repos\/octo-org\/portal\/contents\/([^?]+)\?ref=(.+)$/.exec(path) ?? [];
    const text = filesAt[ref]?.[file];
    return text === undefined ? new Response('{"message":"Not Found"}', {status: 404}) : new Response(text);
  });
  return {send: send as unknown as typeof fetch, calls};
}

describe('[155] production deploys read from GitHub deployments', () => {
  let t: TestDb;
  let appId: string;

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    t = await createTestDb();
    const avery = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    appId = (await createApp(t.db, t.workspaceId, {name: 'Northwind Portal', kind: APP_KIND.inHouse, ownerId: avery.id})).id;
    const credential = await addCredential(t.db, t.workspaceId, {label: 'Read-only portal token', token: TOKEN}, ACTOR);
    await linkRepository(t.db, t.workspaceId, appId, {owner: 'octo-org', name: 'portal', credentialId: credential.id});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const reports = () =>
    t.db
      .select({buildId: deployReports.buildId, environment: deployReports.environment, component: deployReports.component, commit: deployReports.commitSha, branch: deployReports.branch, packageCount: deployReports.packageCount})
      .from(deployReports);
  const packages = async () =>
    Object.fromEntries((await t.db.select({name: appDependencies.name, version: appDependencies.currentVersion}).from(appDependencies)).map(({name, version}) => [name, version]));
  const whatWasRead = async (send: typeof fetch) => {
    const result = JSON.parse(JSON.stringify(await checkNow(t.db, t.workspaceId, appId, OPERATOR_ACTOR, send))) as DependencyCheck;
    return checkResultView(result).sections.find((section) => section.heading === 'What was read')?.lines;
  };

  it('AC1: every GitHub read takes the newest successful production deployment, reads its lockfile at that commit as the repository read chooses it, and records a production deploy report', async () => {
    const github = fakeGitHub();

    expect(await syncAllRepositories(t.db, t.workspaceId, github.send)).toEqual({synced: 1, failed: 0, notRead: 0});

    expect(await reports()).toEqual([{buildId: 'github-deployment-9002', environment: 'production', component: 'main', commit: DEPLOYED, branch: 'main', packageCount: 1}]);
    // The deployments, the newest one's latest status, then the package files at its commit in the order the repository read asks for them.
    const atCommit = MANIFEST_READ_ORDER.map((file) => `${REPO}/contents/${file}?ref=${DEPLOYED}`);
    expect(github.calls).toEqual(expect.arrayContaining([`${REPO}/deployments?per_page=100`, `${REPO}/deployments/9002/statuses?per_page=1`, ...atCommit]));
    expect(github.calls.filter((call) => call.includes(`ref=${DEPLOYED}`))).toEqual(atCommit);
  }, 60_000);

  it('AC2: the deployment is recorded before the repository read applies packages, so the app shows what production runs', async () => {
    const report = await syncRepositoryReporting(t.db, t.workspaceId, appId, fakeGitHub().send, new Date('2026-12-05T11:00:00Z'));

    // Production runs react 19.0.0; main's 19.1.0 waits for the next deploy, and main's new zod is added.
    expect(await packages()).toEqual({react: '19.0.0', zod: '3.24.1', vitest: '3.2.4'});
    expect(report).toMatchObject({isOk: true, isDeploysTruth: true, notApplied: [{name: 'react', from: '19.0.0', to: '19.1.0'}]});
    expect(report.githubDeploy).toEqual({status: GITHUB_DEPLOY_READ.read, deployedAt: new Date('2026-12-04T16:20:00Z'), commit: DEPLOYED});
  }, 60_000);

  it("AC3: with no Deployments access, no successful production deployment, or no lockfile at its commit, nothing is recorded, the read runs as before, and What was read says which", async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, {status: 503})));
    const failed = deployment({id: 9003, state: 'failure'});
    const cases = [
      {github: fakeGitHub({deployments: 403}), line: "The token can't read Deployments, so production deploys on GitHub were not read: give it read-only Deployments access"},
      {github: fakeGitHub({deployments: 404}), line: "The token can't read Deployments, so production deploys on GitHub were not read: give it read-only Deployments access"},
      {github: fakeGitHub({deployments: [failed]}), line: 'No successful production deploy on GitHub, so none was recorded'},
      {github: fakeGitHub({filesAt: {[DEPLOYED]: {'package.json': '{"dependencies":{"react":"^19.0.0"}}'}}}), line: `Did not record the production deploy on GitHub of 4 Dec 2026 (commit 4c1d9e0): its commit has no lockfile`},
    ];

    for (const {github, line} of cases) {
      expect(await whatWasRead(github.send)).toEqual(['package-lock.json from GitHub repository octo-org/portal, branch main', line]);
      expect(await reports()).toEqual([]);
      expect(await packages()).toEqual({react: '19.1.0', zod: '3.24.1', vitest: '3.2.4'});
    }

    expect((await whatWasRead(fakeGitHub().send))?.[1]).toBe('Read the production deploy on GitHub of 4 Dec 2026 (commit 4c1d9e0)');
  }, 60_000);

  const RATE_LIMITED_LINE = "GitHub's rate limit was reached, so production deploys on GitHub were not read: they will be read next time";
  const NO_ACCESS_LINE = "The token can't read Deployments, so production deploys on GitHub were not read: give it read-only Deployments access";

  it('[156] AC1: a Deployments read GitHub refuses for its rate limit (403 or 429 with no requests remaining or a Retry-After) says the rate limit was reached, not that the token lacks access', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, {status: 503})));
    const cases = [
      fakeGitHub({deployments: 403, headers: {'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1796572800'}}),
      fakeGitHub({deployments: 403, headers: {'x-ratelimit-remaining': '4211', 'retry-after': '60'}}),
      fakeGitHub({deployments: 429, headers: {'retry-after': '60'}}),
    ];

    for (const github of cases) {
      expect(await whatWasRead(github.send)).toEqual(['package-lock.json from GitHub repository octo-org/portal, branch main', RATE_LIMITED_LINE]);
      expect(await reports()).toEqual([]);
    }
  }, 60_000);

  it("[156] AC2: a 403 with requests left in GitHub's rate limit is the token's access: it still says the token can't read Deployments", async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, {status: 503})));

    expect((await whatWasRead(fakeGitHub({deployments: 403, headers: {'x-ratelimit-remaining': '4999'}}).send))?.[1]).toBe(NO_ACCESS_LINE);
  }, 60_000);

  it('[156] edge: the rate limit running out on a deployment status read says the rate limit was reached, and nothing is recorded', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, {status: 503})));
    const github = fakeGitHub();
    const send = (async (input: string | URL) =>
      String(input).includes('/statuses') ? new Response('{"message":"API rate limit exceeded"}', {status: 403, headers: {'x-ratelimit-remaining': '0'}}) : github.send(input)) as typeof fetch;

    expect((await whatWasRead(send))?.[1]).toBe(RATE_LIMITED_LINE);
    expect(await reports()).toEqual([]);
  }, 60_000);

  it('AC5: an Azure DevOps read is unchanged: no deployments are asked for and no deploy report is recorded', async () => {
    const azure = await addCredential(t.db, t.workspaceId, {provider: SOURCE_PROVIDER.azureDevOps, label: 'Code read', token: 'fictionalazuredevopspat0123456789abcdefghijklmnopq'}, ACTOR);
    await linkRepository(t.db, t.workspaceId, appId, {provider: SOURCE_PROVIDER.azureDevOps, owner: 'contoso', project: 'Portal', name: 'portal-web', credentialId: azure.id});
    const repo = `${AZURE_DEVOPS_URL}/contoso/Portal/_apis/git/repositories/portal-web`;
    const calls: string[] = [];
    const send = (async (input: string | URL) => {
      const url = String(input);
      calls.push(url);
      const [path, query] = url.split('?');
      if (path === repo) return Response.json({defaultBranch: 'refs/heads/main', isDisabled: false});
      if (path === `${repo}/pushes`) return Response.json({value: [{date: '2026-12-05T08:00:00Z'}]});
      return path === `${repo}/items` && new URLSearchParams(query).get('path') === '/package-lock.json' ? new Response(MAIN_LOCK) : new Response('{}', {status: 404});
    }) as typeof fetch;

    const report = await syncRepositoryReporting(t.db, t.workspaceId, appId, send);

    expect(report).toMatchObject({isOk: true, manifestFile: 'package-lock.json', githubDeploy: null, isDeploysTruth: false});
    expect(calls.every((url) => url.startsWith(AZURE_DEVOPS_URL) && !url.includes('deployments'))).toBe(true);
    expect(await reports()).toEqual([]);
    expect(await packages()).toEqual({react: '19.1.0', zod: '3.24.1', vitest: '3.2.4'});
  }, 60_000);

  it('edge: a Preview deployment is ignored, and when the newest production deployment failed the older successful one is used', async () => {
    const github = fakeGitHub({
      deployments: [
        deployment({id: 9010, environment: 'Preview', production_environment: false, sha: OLDER, state: 'success'}),
        deployment({id: 9009, state: 'failure', sha: OLDER}),
        deployment({id: 9002, state: 'success'}),
      ],
    });

    await syncRepositoryReporting(t.db, t.workspaceId, appId, github.send);

    expect((await reports()).map((report) => [report.buildId, report.commit])).toEqual([['github-deployment-9002', DEPLOYED]]);
    expect(github.calls.filter((call) => call.includes('/statuses'))).toEqual([`${REPO}/deployments/9009/statuses?per_page=1`, `${REPO}/deployments/9002/statuses?per_page=1`]);
  }, 60_000);

  it('edge: "Production – letsstay" counts as production though GitHub does not flag it, in any letter case', async () => {
    await syncRepositoryReporting(t.db, t.workspaceId, appId, fakeGitHub({deployments: [deployment({id: 9020, environment: 'PRODUCTION – letsstay', production_environment: false, state: 'success'})]}).send);

    expect((await reports()).map((report) => report.buildId)).toEqual(['github-deployment-9020']);
  }, 60_000);

  it('edge: the same deployment read twice records one report, and its files are not read again', async () => {
    await syncRepositoryReporting(t.db, t.workspaceId, appId, fakeGitHub().send);
    const again = fakeGitHub();

    const report = await syncRepositoryReporting(t.db, t.workspaceId, appId, again.send);

    expect(await reports()).toHaveLength(1);
    expect(report.githubDeploy).toMatchObject({status: GITHUB_DEPLOY_READ.read, commit: DEPLOYED});
    expect(again.calls.filter((call) => call.includes(`ref=${DEPLOYED}`))).toEqual([]);
  }, 60_000);

  it('security: a deployment whose sha or ref is not a valid commit or branch name is never called with, and its creator is never stored', async () => {
    const steering = '../../../orgs/octo-org/members?x=';
    const github = fakeGitHub({deployments: [deployment({id: 9030, sha: steering, state: 'success'}), deployment({id: '9031/../9002', state: 'success'}), deployment({id: 9002, ref: 'main\nX-Injected: 1', state: 'success'})]});

    const report = await syncRepositoryReporting(t.db, t.workspaceId, appId, github.send);

    expect(report.isOk).toBe(true);
    expect(github.calls.filter((call) => call.includes('/statuses'))).toEqual([`${REPO}/deployments/9002/statuses?per_page=1`]);
    expect(github.calls.some((call) => call.includes('orgs') || call.includes('9031') || call.includes('Injected'))).toBe(false);
    expect(await reports()).toEqual([expect.objectContaining({buildId: 'github-deployment-9002', commit: DEPLOYED, branch: null})]);
    expect(JSON.stringify(await t.db.select().from(deployReports))).not.toContain('avery-fictional');
  }, 60_000);
});
