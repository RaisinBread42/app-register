import {randomBytes} from 'node:crypto';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {callApi} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApiKey} from '@/lib/services/api-keys';
import {fakeAzure, FAKE_CLIENT, FAKE_SECRET, FAKE_TENANT, siteRow} from '@/lib/services/test/fake-azure';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** [86] The Azure connection through the handlers (PGlite), against the OpenAPI spec, with a fake Azure. Fictional data only. */

const CONNECTION = {tenantId: FAKE_TENANT, clientId: FAKE_CLIENT, clientSecret: FAKE_SECRET};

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
});
