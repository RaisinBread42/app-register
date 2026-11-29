import {randomBytes} from 'node:crypto';
import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, GITHUB_API_URL, MEMBER_ROLE, NPM_REGISTRY_URL} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {appDependencies, sourceCredentials, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {fakeRegistry} from '@/lib/services/test/fake-registry';
import {addUser} from '@/lib/services/users';
import {signIn} from '@/lib/services/sessions';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/**
 * ADV42 (adversarial) through the route handlers (PGlite), against the OpenAPI spec. A fake GitHub and a fake npm
 * registry and OSV stand behind `fetch`: nothing real is called and every token is fictional.
 *
 * Contract under test: docs/api.md "GitHub sync ([42])": "Dependencies are imported as through the import API, then
 * checked", and the routes' own doc comments: POST /api/apps/:id/repository "links the repository … and syncs it at
 * once; the dependencies it declared are then checked", POST …/repository/sync "reads the linked repository now; its
 * dependencies are then checked".
 */

const TOKEN = 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop';
const LOCK = JSON.stringify({lockfileVersion: 3, packages: {'': {dependencies: {react: '^19.0.0'}}, 'node_modules/react': {version: '19.1.0'}}});
const PASSWORD = 'correct horse battery staple 42';

/** A fake GitHub (one repository, its lockfile) in front of a fake npm registry and OSV; every URL asked is recorded. */
function fakeOutside() {
  const registry = fakeRegistry({latest: {react: '19.2.0'}});
  const urls: string[] = [];
  const send = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    urls.push(url);
    if (url === `${GITHUB_API_URL}/repos/octo-org/portal`) return Response.json({default_branch: 'main', pushed_at: '2026-11-27T10:00:00Z', archived: false});
    if (url === `${GITHUB_API_URL}/repos/octo-org/portal/contents/package-lock.json?ref=main`) return new Response(LOCK);
    if (url.startsWith(GITHUB_API_URL)) return new Response('{"message":"Not Found"}', {status: 404});
    return registry.fetch(url, init);
  });
  return {send, urls, registryCalls: () => urls.filter((url) => url.startsWith(NPM_REGISTRY_URL))};
}

describe('ADV42 GitHub sync through the API (adversarial)', () => {
  let key: string;
  let outside: ReturnType<typeof fakeOutside>;
  const api = (method: string, url: string, body?: unknown) => callApi(key, method, url, {body});

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    outside = fakeOutside();
    vi.stubGlobal('fetch', outside.send);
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
  const checkedAt = async (appId: string) => (await t.db.select({at: appDependencies.checkedAt}).from(appDependencies).where(eq(appDependencies.appId, appId))).map((row) => row.at);

  it('control: the import API checks what it imported against the registry once it has committed', async () => {
    const appId = await newApp('Imported App');
    expect((await api('POST', `/api/apps/${appId}/dependencies/import`, LOCK)).status).toBe(200);
    expect(outside.registryCalls()).toEqual([`${NPM_REGISTRY_URL}/react/latest`]);
    expect((await checkedAt(appId)).every((at) => at !== null)).toBe(true);
  }, 60_000);

  it('ADV42-8: linking a repository imports its dependencies and then checks them, as the import API does', async () => {
    const appId = await newApp('Northwind Portal');
    const credential = (await api('POST', '/api/settings/source-credentials', {label: 'Read-only', token: TOKEN})).body.credential;

    const linked = await api('POST', `/api/apps/${appId}/repository`, {owner: 'octo-org', name: 'portal', credentialId: credential.id});

    expect(linked.body.sync).toMatchObject({isOk: true, manifestFile: 'package-lock.json'});
    expect(await t.db.select({name: appDependencies.name}).from(appDependencies).where(eq(appDependencies.appId, appId))).toEqual([{name: 'react'}]);
    // "the dependencies it declared are then checked"
    expect(outside.registryCalls()).toEqual([`${NPM_REGISTRY_URL}/react/latest`]);
    expect(await checkedAt(appId)).not.toContain(null);
  }, 60_000);

  it('ADV42-9: Sync now imports the dependencies and then checks them, as the import API does', async () => {
    const appId = await newApp('Northwind Portal');
    const credential = (await api('POST', '/api/settings/source-credentials', {label: 'Read-only', token: TOKEN})).body.credential;
    // Linked while GitHub had no manifest yet: nothing imported, nothing checked.
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"message":"Not Found"}', {status: 404})));
    await api('POST', `/api/apps/${appId}/repository`, {owner: 'octo-org', name: 'portal', credentialId: credential.id});
    vi.stubGlobal('fetch', outside.send);

    const synced = await api('POST', `/api/apps/${appId}/repository/sync`);

    expect(synced.body.sync).toMatchObject({isOk: true, manifestFile: 'package-lock.json'});
    // "its dependencies are then checked"
    expect(outside.registryCalls()).toEqual([`${NPM_REGISTRY_URL}/react/latest`]);
    expect(await checkedAt(appId)).not.toContain(null);
  }, 60_000);

  // ---- hunted, expected to hold ----

  it('holds: an Admin of another workspace cannot rotate, revoke or link with this workspace’s token, nor learn it exists', async () => {
    const mine = (await api('POST', '/api/settings/source-credentials', {label: 'Read-only', token: TOKEN})).body.credential;
    const workspaceB = newId();
    await t.db.insert(workspaces).values({id: workspaceB, name: 'Fabrikam', slug: 'fabrikam'});
    await addUser(t.db, workspaceB, {name: 'Blake Admin', email: 'blake@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    const blake = (await signIn(t.db, {email: 'blake@example.test', password: PASSWORD})).token;
    const keyB = (await createApiKey(t.db, workspaceB, 'B script')).key;
    const ownerB = (await callApi(keyB, 'POST', '/api/people', {body: {name: 'Bo Owner', email: 'bo@example.test'}})).body.person;
    const appB = (await callApi(keyB, 'POST', '/api/apps', {body: {name: 'Fabrikam Portal', kind: APP_KIND.inHouse, ownerId: ownerB.id}})).body.app.id;

    expect((await callApi(blake, 'POST', `/api/settings/source-credentials/${mine.id}/rotate`, {body: {token: `${TOKEN}zz`}})).status).toBe(404);
    expect((await callApi(blake, 'POST', `/api/settings/source-credentials/${mine.id}/revoke`)).status).toBe(404);
    expect((await callApi(blake, 'POST', `/api/apps/${appB}/repository`, {body: {owner: 'octo-org', name: 'portal', credentialId: mine.id}})).status).toBe(404);
    expect((await callApi(blake, 'GET', '/api/settings/source-credentials')).body.credentials).toEqual([]);
    const [row] = await t.db.select().from(sourceCredentials).where(eq(sourceCredentials.id, mine.id));
    expect({revokedAt: row.revokedAt, hint: row.secretHint}).toEqual({revokedAt: null, hint: 'mnop'});
    expect(outside.urls.filter((url) => url.startsWith(GITHUB_API_URL))).toEqual([]);
  }, 60_000);

  it('holds: the workspace export never carries the token, its ciphertext, IV or tag', async () => {
    const appId = await newApp('Northwind Portal');
    const credential = (await api('POST', '/api/settings/source-credentials', {label: 'Read-only', token: TOKEN})).body.credential;
    await api('POST', `/api/apps/${appId}/repository`, {owner: 'octo-org', name: 'portal', credentialId: credential.id});
    const [row] = await t.db.select().from(sourceCredentials);

    const exported = await api('GET', '/api/workspace/export');

    expect(exported.status).toBe(200);
    const bytes = (exported.body as Buffer).toString('latin1');
    for (const secret of [TOKEN, TOKEN.slice(0, 24), row.secretCiphertext, row.secretIv, row.secretTag]) {
      expect(bytes).not.toContain(secret);
    }
    expect(bytes).toContain('source_credentials.csv');
    expect(bytes).toContain('app_repositories.csv');
  }, 60_000);

  it('holds: no answer, audit event or log line from adding, rotating, linking, syncing and revoking ever holds the token', async () => {
    const logs = [vi.spyOn(console, 'log'), vi.spyOn(console, 'error'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'info')];
    const appId = await newApp('Northwind Portal');
    const answers: unknown[] = [];
    const credential = (await api('POST', '/api/settings/source-credentials', {label: 'Read-only', token: TOKEN})).body.credential;
    const rotated = 'github_pat_11FICTIONAL1111111111_rotatedtokenvalue';
    answers.push(credential);
    answers.push((await api('POST', `/api/settings/source-credentials/${credential.id}/rotate`, {token: rotated})).body);
    answers.push((await api('POST', `/api/apps/${appId}/repository`, {owner: 'octo-org', name: 'portal', credentialId: credential.id})).body);
    answers.push((await api('POST', `/api/apps/${appId}/repository/sync`)).body);
    answers.push((await api('GET', `/api/apps/${appId}/repository`)).body);
    answers.push((await api('POST', '/api/sources/sync')).body);
    answers.push((await api('POST', `/api/settings/source-credentials/${credential.id}/revoke`)).body);
    answers.push((await api('GET', '/api/audit-events?limit=100')).body);
    answers.push((await api('GET', '/api/settings/source-credentials')).body);
    const said = JSON.stringify([answers, logs.flatMap((spy) => spy.mock.calls)]);
    for (const secret of [TOKEN, rotated]) {
      expect(said).not.toContain(secret.slice(0, 30));
    }
    vi.restoreAllMocks();
  }, 60_000);
});
