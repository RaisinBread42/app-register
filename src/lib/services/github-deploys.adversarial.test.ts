import {randomBytes} from 'node:crypto';
import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, GITHUB_API_URL, GITHUB_DEPLOY_READ} from '@/lib/constants';
import {appDependencies, appRepositories, deployReports} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApp} from './apps';
import {createPerson} from './people';
import {addCredential, linkRepository, syncRepositoryReporting} from './source-sync';

/** ADV155 (adversarial review of [155]): GitHub deployments against a fake GitHub answering by path. Fictional data only. */

const TOKEN = 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop';
const ACTOR = {name: 'Morgan Admin', keyId: null};
const REPO = '/repos/octo-org/portal';
const DEPLOYED = '4c1d9e0a7b3f5e2d8c6a1b0f9e8d7c6b5a4f3e2d';
const lockfile = (react: string) => JSON.stringify({lockfileVersion: 3, packages: {'': {dependencies: {react: `^${react}`}}, 'node_modules/react': {version: react}}});

/** `deployments`: GitHub's answer status for the deployments call, or one successful production deployment. `meanwhile`: runs as `path` is asked for. */
function fakeGitHub(options: {deployments?: number; meanwhile?: {path: string; run: () => Promise<void>}} = {}) {
  const files: Record<string, string> = {main: lockfile('19.1.0'), [DEPLOYED]: lockfile('19.0.0')};
  return (async (input: string | URL) => {
    const path = String(input).replace(GITHUB_API_URL, '');
    if (options.meanwhile?.path === path) await options.meanwhile.run();
    if (path === REPO) return Response.json({default_branch: 'main', pushed_at: '2026-12-05T10:00:00Z', archived: false});
    if (path === `${REPO}/deployments?per_page=100`) {
      return options.deployments
        ? new Response('{"message":"Server Error"}', {status: options.deployments})
        : Response.json([{id: 9002, sha: DEPLOYED, ref: 'main', environment: 'Production', production_environment: true, created_at: '2026-12-04T16:20:00Z'}]);
    }
    if (path === `${REPO}/deployments/9002/statuses?per_page=1`) return Response.json([{state: 'success'}]);
    const [, ref] = /^\/repos\/octo-org\/portal\/contents\/package-lock\.json\?ref=(.+)$/.exec(path) ?? [];
    return ref && ref in files ? new Response(files[ref]) : new Response('{"message":"Not Found"}', {status: 404});
  }) as typeof fetch;
}

describe('ADV155 production deploys from GitHub deployments (adversarial)', () => {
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

  afterEach(() => vi.unstubAllEnvs());

  it('ADV155-2: GitHub failing on the deployments call (502) records nothing and the repository read still works, saying so', async () => {
    const report = await syncRepositoryReporting(t.db, t.workspaceId, appId, fakeGitHub({deployments: 502}));

    expect(report).toMatchObject({isOk: true, manifestFile: 'package-lock.json', githubDeploy: {status: GITHUB_DEPLOY_READ.failed}});
    expect(await t.db.select().from(deployReports)).toEqual([]);
    expect(await t.db.select({version: appDependencies.currentVersion}).from(appDependencies)).toEqual([{version: '19.1.0'}]);
  }, 60_000);

  it('ADV155-4: a repository unlinked while its deployment is read records no deploy report from it', async () => {
    const unlink = async () => {
      await t.db.delete(appRepositories).where(eq(appRepositories.appId, appId));
    };
    const report = await syncRepositoryReporting(t.db, t.workspaceId, appId, fakeGitHub({meanwhile: {path: `${REPO}/contents/package-lock.json?ref=${DEPLOYED}`, run: unlink}}));

    expect(report.isLinkChanged).toBe(true);
    expect(await t.db.select().from(deployReports)).toEqual([]);
    expect(await t.db.select().from(appDependencies)).toEqual([]);
  }, 60_000);
});
