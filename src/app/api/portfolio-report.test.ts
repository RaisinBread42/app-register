import {beforeEach, describe, expect, it, vi} from 'vitest';
import {API_KEY_SCOPE, APP_KIND, CSV_CONTENT_TYPE, PORTFOLIO_CSV_COLUMNS} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {parseCsv} from '@/lib/csv';
import {newId} from '@/lib/db/ids';
import {workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApiKey} from '@/lib/services/api-keys';
import {createApp} from '@/lib/services/apps';
import {createPerson} from '@/lib/services/people';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** [45] GET /api/reports/portfolio through its handler (PGlite). Fictional data only. */

describe('[45] portfolio report API', () => {
  beforeEach(async () => {
    t = await createTestDb();
  });

  it('AC2: a full-access key gets the report as CSV, with only its own workspace in it; a key scoped to the register does not, as with the notices', async () => {
    const owner = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    await createApp(t.db, t.workspaceId, {name: 'Customer Portal', kind: APP_KIND.inHouse, ownerId: owner.id});
    const other = newId();
    await t.db.insert(workspaces).values({id: other, name: 'Fabrikam', slug: 'fabrikam'});
    const otherOwner = await createPerson(t.db, other, {name: 'Bo Owner', email: 'bo@example.test'});
    await createApp(t.db, other, {name: 'Fabrikam Shop', kind: APP_KIND.saas, ownerId: otherOwner.id});
    const full = (await createApiKey(t.db, t.workspaceId, 'Reporting job')).key;

    const report = await callApi(full, 'GET', '/api/reports/portfolio');
    expect(report.status).toBe(200);
    expect(report.headers.get('content-type')).toBe(CSV_CONTENT_TYPE);
    const rows = parseCsv(String(report.body));
    expect(rows[0]).toEqual([...PORTFOLIO_CSV_COLUMNS]);
    expect(rows.slice(1).map((row) => row[0])).toEqual(['Customer Portal']);
    const reader = (await createApiKey(t.db, t.workspaceId, 'Reader', {scopes: [API_KEY_SCOPE.appsRead]})).key;
    expect((await callApi(reader, 'GET', '/api/reports/portfolio')).status).toBe(403);
  });
});
