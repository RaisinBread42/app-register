import {beforeEach, describe, expect, it, vi} from 'vitest';
import {API_KEY_SCOPE} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApiKey} from '@/lib/services/api-keys';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** [46] GET/PATCH /api/settings/notice-summaries through the handlers (PGlite), answers checked against the spec. */

describe('[46] notice summaries setting API', () => {
  beforeEach(async () => {
    t = await createTestDb();
  });

  it('AC3: it reads off by default; a full-access key turns it on, and a repeat answers the same; a scoped key may not change it', async () => {
    const admin = (await createApiKey(t.db, t.workspaceId, 'Admin script')).key;
    expect((await callApi(admin, 'GET', '/api/settings/notice-summaries')).body).toEqual({isEnabled: false});
    expect((await callApi(admin, 'PATCH', '/api/settings/notice-summaries', {body: {isEnabled: true}})).body).toEqual({isEnabled: true});
    expect((await callApi(admin, 'PATCH', '/api/settings/notice-summaries', {body: {isEnabled: true}})).body).toEqual({isEnabled: true});
    expect((await callApi(admin, 'PATCH', '/api/settings/notice-summaries', {body: {isEnabled: 'on'}})).status).toBe(400);
    const scoped = (await createApiKey(t.db, t.workspaceId, 'Register', {scopes: [API_KEY_SCOPE.appsRead, API_KEY_SCOPE.appsWrite]})).key;
    expect((await callApi(scoped, 'PATCH', '/api/settings/notice-summaries', {body: {isEnabled: false}})).status).toBe(403);
    expect((await callApi(admin, 'GET', '/api/settings/notice-summaries')).body).toEqual({isEnabled: true});
  });
});
