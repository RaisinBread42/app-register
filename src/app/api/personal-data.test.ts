import {beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, BEARER_PREFIX, REMOVED_PERSON_NAME, ZIP_CONTENT_TYPE} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {readStoredZip} from '@/lib/zip';
import {APPLICATIONS_REGISTER_SCOPES} from '@/lib/constants';
import {createApiKey} from '@/lib/services/api-keys';
import {GET as exportGet} from '@/app/api/workspace/export/route';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** [41] Export, remove personal data and retention through the handlers (PGlite), checked against the OpenAPI spec. Fictional data only. */

describe('[41] export, personal data and retention API', () => {
  let key: string;
  const api = (method: string, url: string, body?: unknown) => callApi(key, method, url, {body});

  beforeEach(async () => {
    t = await createTestDb();
    key = (await createApiKey(t.db, t.workspaceId, 'Admin script')).key;
  });

  it('AC1-AC3: the export is a ZIP of CSV files; a person is removed once their application has another owner; retention runs', async () => {
    const avery = (await api('POST', '/api/people', {name: 'Avery Owner', email: 'avery@example.test'})).body.person;
    const blake = (await api('POST', '/api/people', {name: 'Blake Backup', email: 'blake@example.test'})).body.person;
    const app = (await api('POST', '/api/apps', {name: 'Northwind Portal', kind: APP_KIND.saas, ownerId: avery.id})).body.app;

    const exported = await api('GET', '/api/workspace/export');
    expect(exported.headers.get('content-type')).toBe(ZIP_CONTENT_TYPE);
    // [55] callApi collects the stream for assertions; the handler itself answers with a ReadableStream body.
    const names = readStoredZip(exported.body).map((entry) => entry.name);
    expect(names).toEqual(expect.arrayContaining(['README.txt', 'workspace.csv', 'users.csv', 'people.csv', 'apps.csv', 'audit_events.csv']));

    expect((await api('POST', `/api/people/${avery.id}/remove-personal-data`)).status).toBe(400);
    await api('PATCH', `/api/apps/${app.id}`, {ownerId: blake.id});
    const removed = await api('POST', `/api/people/${avery.id}/remove-personal-data`);
    expect(removed.body.person).toMatchObject({name: REMOVED_PERSON_NAME, status: 'left'});
    expect((await api('POST', `/api/people/${crypto.randomUUID()}/remove-personal-data`)).status).toBe(404);
    expect((await api('POST', '/api/retention/apply')).body.retention).toMatchObject({alertDeliveries: 0, digestDeliveries: 0});
  }, 60_000);

  it('[55] AC1: the export route answers with a ReadableStream body, not a buffered byte array', async () => {
    const response = await exportGet(new Request('http://localhost/api/workspace/export', {headers: {authorization: BEARER_PREFIX + key}}));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe(ZIP_CONTENT_TYPE);
    expect(response.body).toBeInstanceOf(ReadableStream);
  }, 60_000);

  it('a key from Settings gets 403 on all four: the export holds everyone\'s emails', async () => {
    const scoped = (await createApiKey(t.db, t.workspaceId, 'From Settings', {scopes: [...APPLICATIONS_REGISTER_SCOPES]})).key;
    expect((await callApi(scoped, 'GET', '/api/workspace/export')).status).toBe(403);
    expect((await callApi(scoped, 'POST', '/api/retention/apply')).status).toBe(403);
    expect((await callApi(scoped, 'POST', `/api/people/${crypto.randomUUID()}/remove-personal-data`)).status).toBe(403);
    // [140] Nor may it ask how many approved inspection reports name someone.
    expect((await callApi(scoped, 'GET', `/api/people/${crypto.randomUUID()}/remove-personal-data`)).status).toBe(403);
  }, 60_000);
});
