import {randomBytes} from 'node:crypto';
import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, DEPLOY_ENVIRONMENT_PRODUCTION, GITHUB_API_URL} from '@/lib/constants';
import {callApi as callApiOnce, type RequestOptions} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {appDependencies} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApiKey} from '@/lib/services/api-keys';
import {signIn} from '@/lib/services/sessions';
import {fakeRegistry} from '@/lib/services/test/fake-registry';
import {createFirstAdmin} from '@/lib/services/users';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/**
 * [59] D23: an AI agent's dependency imports only add and update, and a repository sync is an import. Through the real
 * routes (PGlite), with a fake GitHub and npm registry behind `fetch`. Fictional data only.
 */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const TOKEN = 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop';
const lockOf = (deps: Record<string, string>) =>
  JSON.stringify({
    lockfileVersion: 3,
    packages: {'': {dependencies: Object.fromEntries(Object.keys(deps).map((name) => [name, `^${deps[name]}`]))}, ...Object.fromEntries(Object.entries(deps).map(([name, version]) => [`node_modules/${name}`, {version}]))},
  });
const callApi = (token: string, method: string, url: string, options: RequestOptions = {}) =>
  callApiOnce(token, method, url, {...options, idempotencyKey: options.idempotencyKey ?? (method === 'POST' ? newId() : undefined)});
const signedOut = (method: string, url: string, body?: unknown) => callApi('', method, url, {body, key: null});
const npm = (name: string, version: string) => ({ecosystem: 'npm', name, version});

describe('[59] an AI agent\'s repository sync', () => {
  let admin: string;
  let agent: string;
  let apiKey: string;
  let appId: string;
  let lock = lockOf({react: '19.1.0', lodash: '4.17.21'});

  beforeEach(async () => {
    t = await createTestDb();
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    lock = lockOf({react: '19.1.0', lodash: '4.17.21'});
    const registry = fakeRegistry({latest: {express: '4.21.2', react: '19.2.0', lodash: '4.17.21'}});
    vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === `${GITHUB_API_URL}/repos/octo-org/portal`) return Response.json({default_branch: 'main', pushed_at: '2026-11-27T10:00:00Z', archived: false});
      if (url === `${GITHUB_API_URL}/repos/octo-org/portal/contents/package-lock.json?ref=main`) return new Response(lock);
      if (url.startsWith(GITHUB_API_URL)) return new Response('{"message":"Not Found"}', {status: 404});
      return registry.fetch(url, init);
    });
    const workspaceId = (await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP)).workspaceId;
    admin = (await signIn(t.db, {email: 'morgan@example.test', password: PASSWORD})).token;
    apiKey = (await createApiKey(t.db, workspaceId, 'Build pipeline')).key;
    const owner = (await callApi(admin, 'POST', '/api/people', {body: {name: 'Avery Owner', email: 'avery.owner@example.test'}})).body.person;
    appId = (await callApi(admin, 'POST', '/api/apps', {body: {name: 'Harbour Bookings', kind: APP_KIND.inHouse, ownerId: owner.id}})).body.app.id;
    const {userCode, pollToken} = (await signedOut('POST', '/api/agent-connections', {agentName: 'Claude'})).body.request;
    await callApi(admin, 'POST', `/api/agent-connections/requests/${userCode}/decision`, {body: {decision: 'approve'}});
    agent = (await signedOut('POST', '/api/agent-connections/token', {pollToken})).body.token as string;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  async function linkRepository(): Promise<void> {
    const credential = (await callApi(admin, 'POST', '/api/settings/source-credentials', {body: {label: 'Read-only', token: TOKEN}})).body.credential;
    const linked = await callApi(admin, 'POST', `/api/apps/${appId}/repository`, {body: {owner: 'octo-org', name: 'portal', credentialId: credential.id}});
    expect(linked.body.sync).toMatchObject({isOk: true});
  }
  const depNames = async () => (await t.db.select({name: appDependencies.name}).from(appDependencies).where(eq(appDependencies.appId, appId))).map((row) => row.name).sort();
  const depVersions = async () =>
    Object.fromEntries((await t.db.select({name: appDependencies.name, version: appDependencies.currentVersion}).from(appDependencies).where(eq(appDependencies.appId, appId))).map((row) => [row.name, row.version]));
  const sync = async (token: string) => (await callApi(token, 'POST', `/api/apps/${appId}/repository/sync`)).body.sync;

  it('an AI agent\'s repository sync never removes a dependency the manifest no longer lists', async () => {
    await linkRepository();
    expect(await depNames()).toEqual(['lodash', 'react']);
    lock = lockOf({react: '19.1.0'});
    const synced = await callApi(agent, 'POST', `/api/apps/${appId}/repository/sync`);
    expect(synced.body.sync).toMatchObject({isOk: true});
    expect(await depNames()).toEqual(['lodash', 'react']);
  }, 60_000);

  it('an AI agent\'s repository sync still updates versions and adds new packages, as its import does', async () => {
    await linkRepository();
    lock = lockOf({react: '19.2.0', express: '4.21.2'});
    expect(await sync(agent)).toMatchObject({isOk: true});
    expect(await depVersions()).toEqual({react: '19.2.0', express: '4.21.2', lodash: '4.17.21'});
  }, 60_000);

  it('a person\'s or an API key\'s repository sync, and the nightly job, still remove a dependency the manifest no longer lists', async () => {
    await linkRepository();
    lock = lockOf({react: '19.1.0'});
    expect(await sync(admin)).toMatchObject({isOk: true});
    expect(await depNames()).toEqual(['react']);

    lock = lockOf({react: '19.1.0', lodash: '4.17.21'});
    expect(await sync(admin)).toMatchObject({isOk: true});
    lock = lockOf({react: '19.1.0'});
    expect(await sync(apiKey)).toMatchObject({isOk: true});
    expect(await depNames()).toEqual(['react']);

    lock = lockOf({react: '19.1.0', lodash: '4.17.21'});
    expect(await sync(admin)).toMatchObject({isOk: true});
    lock = lockOf({react: '19.1.0'});
    expect((await callApi(admin, 'POST', '/api/sources/sync')).body.sync).toEqual({synced: 1, failed: 0});
    expect(await depNames()).toEqual(['react']);
  }, 60_000);

  it('edge: an AI agent\'s sync of an app whose production deploys report what runs still changes no version and removes nothing', async () => {
    await linkRepository();
    const report = {buildId: '412', environment: DEPLOY_ENVIRONMENT_PRODUCTION, commit: 'abc1234', packages: [npm('react', '19.1.0'), npm('lodash', '4.17.21')]};
    expect((await callApi(apiKey, 'POST', `/api/apps/${appId}/deploy-reports`, {body: report})).status).toBe(201);
    lock = lockOf({react: '19.2.0', express: '4.21.2'});
    expect(await sync(agent)).toMatchObject({isOk: true});
    expect(await depVersions()).toEqual({react: '19.1.0', express: '4.21.2', lodash: '4.17.21'});
  }, 60_000);

  it('edge: an AI agent\'s sync of a lockfile that lists no dependencies at all removes nothing', async () => {
    await linkRepository();
    lock = lockOf({});
    expect(await sync(agent)).toMatchObject({isOk: true});
    expect(await depNames()).toEqual(['lodash', 'react']);
  }, 60_000);
});
