import {randomBytes} from 'node:crypto';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APPLICATIONS_REGISTER_SCOPES, CONNECTED_SOURCE_KIND, SOURCE_PROVIDER, SOURCE_SYNC_STATUS} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApiKey} from '@/lib/services/api-keys';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** [88] Sources and syncing through the handler (PGlite), against the OpenAPI spec. Fictional tokens only. */

const TOKEN = 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop';

describe('[88] GET /api/settings/connected-sources', () => {
  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    t = await createTestDb();
  });

  afterEach(() => vi.unstubAllEnvs());

  it('answers the connected sources to an Admin key, never a token or its last characters, and refuses a key scoped to the register', async () => {
    const admin = (await createApiKey(t.db, t.workspaceId, 'Admin script')).key;
    await callApi(admin, 'POST', '/api/settings/source-credentials', {body: {provider: SOURCE_PROVIDER.github, label: 'Read-only portal token', token: TOKEN}});

    const answer = await callApi(admin, 'GET', '/api/settings/connected-sources');
    expect(answer.status).toBe(200);
    expect(answer.body.sources.map(({kind, scope, status}: {kind: string; scope: string | null; status: string}) => ({kind, scope, status}))).toEqual([
      {kind: CONNECTED_SOURCE_KIND.github, scope: 'Read-only portal token', status: SOURCE_SYNC_STATUS.notReadYet},
      {kind: CONNECTED_SOURCE_KIND.deployReports, scope: null, status: SOURCE_SYNC_STATUS.notReadYet},
      {kind: CONNECTED_SOURCE_KIND.mcp, scope: null, status: SOURCE_SYNC_STATUS.notReadYet},
    ]);
    expect(JSON.stringify(answer.body)).not.toContain(TOKEN);
    expect(JSON.stringify(answer.body)).not.toContain('mnop');

    const scoped = (await createApiKey(t.db, t.workspaceId, 'From Settings', {scopes: [...APPLICATIONS_REGISTER_SCOPES]})).key;
    expect((await callApi(scoped, 'GET', '/api/settings/connected-sources')).status).toBe(403);
  }, 60_000);
});
