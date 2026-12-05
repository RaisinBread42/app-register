import {randomBytes} from 'node:crypto';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, PLAN, PLAN_LIMIT_ERROR} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {OPERATOR_ACTOR} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {createApp} from '@/lib/services/apps';
import {createPerson} from '@/lib/services/people';
import {setWorkspacePlan} from '@/lib/services/plans';
import {fakeAzure, FAKE_CLIENT, FAKE_SECRET, FAKE_TENANT, siteRow} from '@/lib/services/test/fake-azure';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** [86] The Azure connection through the handlers (PGlite), against the OpenAPI spec, with a fake Azure. Fictional data only. */

const CONNECTION = {tenantId: FAKE_TENANT, clientId: FAKE_CLIENT, clientSecret: FAKE_SECRET};
const GITHUB_TOKEN = {label: 'Read-only', token: 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop'};

describe('[86] Azure connection API', () => {
  let key: string;
  const api = (method: string, url: string, body?: unknown, idempotencyKey?: string) => callApi(key, method, url, {body, idempotencyKey});

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    vi.stubGlobal('fetch', fakeAzure({resources: [siteRow('quay-tracker-prod')]}).send);
    t = await createTestDb();
    key = (await createApiKey(t.db, t.workspaceId, 'Admin script')).key;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('security: the secret is never answered, not even on a replay, and another workspace sees no connection', async () => {
    const sameKey = newId();
    const connected = await api('POST', '/api/settings/azure', CONNECTION, sameKey);
    expect(connected.status).toBe(200);
    const replay = await api('POST', '/api/settings/azure', CONNECTION, sameKey);
    const read = await api('GET', '/api/settings/azure');
    // Saving reads Azure once it has committed.
    expect(read.body.azure).toMatchObject({hint: 'WXYZ', resourceCount: 1, lastError: null});
    const synced = await api('POST', '/api/sources/sync');
    expect(synced.body.azure).toMatchObject({isOk: true, resources: 1});
    expect(JSON.stringify([connected.body, replay.body, read.body, synced.body])).not.toContain(FAKE_SECRET);

    const other = newId();
    await t.db.insert(workspaces).values({id: other, name: 'Fabrikam', slug: 'fabrikam'});
    const otherKey = (await createApiKey(t.db, other, 'Fabrikam script')).key;
    expect((await callApi(otherKey, 'GET', '/api/settings/azure')).body.azure).toBeNull();
    expect((await callApi(otherKey, 'POST', '/api/sources/azure/sync')).status).toBe(404);
    expect((await callApi(otherKey, 'DELETE', '/api/settings/azure')).status).toBe(404);
    expect((await api('DELETE', '/api/settings/azure')).status).toBe(204);
    expect((await api('POST', '/api/sources/sync')).body.azure).toBeNull();
  }, 60_000);

  it('edge: ids that are not GUIDs are refused before anything is stored or called', async () => {
    const refused = await api('POST', '/api/settings/azure', {...CONNECTION, tenantId: 'contoso.onmicrosoft.com/../x'});
    expect(refused.status).toBe(400);
    expect((await api('GET', '/api/settings/azure')).body.azure).toBeNull();
  }, 60_000);

  it('AC3: Link to… links an unlinked resource to an active app; one another app holds is a 409, and another workspace cannot link it', async () => {
    const owner = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    const make = async (name: string) => (await createApp(t.db, t.workspaceId, {name, kind: APP_KIND.inHouse, ownerId: owner.id})).id;
    const quay = await make('Quay Tracker');
    const crew = await make('Crew Rota');
    expect((await api('POST', '/api/settings/azure', CONNECTION)).status).toBe(200);
    const [resource] = (await api('GET', '/api/settings/azure')).body.azure.unlinked;
    const path = `/api/settings/azure/resources/${resource.id}/link`;
    const other = newId();
    await t.db.insert(workspaces).values({id: other, name: 'Fabrikam', slug: 'fabrikam'});
    expect((await callApi((await createApiKey(t.db, other, 'Fabrikam script')).key, 'POST', path, {body: {appId: quay}})).status).toBe(404);
    const linked = await api('POST', path, {appId: quay});
    expect([linked.status, linked.body.azure.linkedCount, linked.body.azure.unlinked]).toEqual([200, 1, []]);
    expect((await api('POST', path, {appId: quay})).status).toBe(200);
    expect((await api('POST', path, {appId: crew})).status).toBe(409);
  }, 60_000);

  it('[83] AC2: on the free plan a GitHub token is the one connected source, so Azure is refused with plan-limit-sources', async () => {
    await setWorkspacePlan(t.db, t.workspaceId, PLAN.free, OPERATOR_ACTOR);
    expect((await api('POST', '/api/settings/source-credentials', GITHUB_TOKEN)).status).toBe(201);
    const refused = await api('POST', '/api/settings/azure', CONNECTION);
    expect([refused.status, refused.body.code]).toEqual([403, PLAN_LIMIT_ERROR.sources]);
    expect((await api('GET', '/api/settings/azure')).body.azure).toBeNull();
  }, 60_000);

  it('[83] AC2: on the free plan Azure is the one connected source, so a GitHub token is refused', async () => {
    await setWorkspacePlan(t.db, t.workspaceId, PLAN.free, OPERATOR_ACTOR);
    expect((await api('POST', '/api/settings/azure', CONNECTION)).status).toBe(200);
    const refused = await api('POST', '/api/settings/source-credentials', GITHUB_TOKEN);
    expect([refused.status, refused.body.code]).toEqual([403, PLAN_LIMIT_ERROR.sources]);
  }, 60_000);

  it('[83] at the free limit, replacing the Azure secret still works: it adds no source', async () => {
    await setWorkspacePlan(t.db, t.workspaceId, PLAN.free, OPERATOR_ACTOR);
    expect((await api('POST', '/api/settings/azure', CONNECTION)).status).toBe(200);
    const replaced = await api('POST', '/api/settings/azure', {...CONNECTION, clientSecret: `${FAKE_SECRET}NEW1`});
    expect([replaced.status, replaced.body.azure.hint]).toEqual([200, 'NEW1']);
  }, 60_000);

  it('[83] a workspace with no plan stored is never limited: a token and Azure both connect', async () => {
    expect((await api('POST', '/api/settings/source-credentials', GITHUB_TOKEN)).status).toBe(201);
    expect((await api('POST', '/api/settings/azure', CONNECTION)).status).toBe(200);
  }, 60_000);
});
