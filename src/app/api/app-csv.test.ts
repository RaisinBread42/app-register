import {beforeEach, describe, expect, it, vi} from 'vitest';
import {API_KEY_SCOPE, CSV_CONTENT_TYPE, IMPORT_ROW_ACTION} from '@/lib/constants';
import {callApi, type RequestOptions} from '@/lib/api/test/client';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApiKey} from '@/lib/services/api-keys';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** [39] The CSV routes end to end through the handlers (PGlite): dry run, commit, replay, export. Fictional data only. */

const FILE = ['name,kind,supplier,owner_name,owner_email', 'Fabrikam Drive,saas,Fabrikam,Blake Backup,blake@example.test', 'Ledgerline,in_house,,Blake Backup,blake@example.test'].join('\n');
const CSV_HEADERS = {'content-type': CSV_CONTENT_TYPE};

describe('[39] CSV import and export API', () => {
  let key: string;
  const api = (method: string, url: string, options?: RequestOptions) => callApi(key, method, url, options);

  beforeEach(async () => {
    t = await createTestDb();
    key = (await createApiKey(t.db, t.workspaceId, 'Test client')).key;
  });

  it('AC3: a dry run, then the commit with its plan; the same Idempotency-Key again answers the same counts and adds nothing', async () => {
    const dry = await api('POST', '/api/apps/import/dry-run?onDuplicate=skip', {body: FILE, headers: CSV_HEADERS});
    expect(dry.status).toBe(200);
    expect(dry.body.plan.rows.map((row: {action: string}) => row.action)).toEqual([IMPORT_ROW_ACTION.create, IMPORT_ROW_ACTION.create]);
    const url = `/api/apps/import?onDuplicate=skip&planHash=${dry.body.plan.planHash}`;
    const first = await api('POST', url, {body: FILE, headers: CSV_HEADERS, idempotencyKey: 'import-once'});
    const again = await api('POST', url, {body: FILE, headers: CSV_HEADERS, idempotencyKey: 'import-once'});
    expect(first.body).toEqual({import: {added: 2, updated: 0, unchanged: 0, removed: 0}});
    expect(again).toMatchObject({status: 200, body: first.body});
    expect((await api('GET', '/api/apps')).body.apps).toHaveLength(2);
    // A new key with the old plan is refused: the register has changed since that dry run.
    expect((await api('POST', url, {body: FILE, headers: CSV_HEADERS})).status).toBe(400);
  });

  it('AC4: the export is CSV with the stable header; it holds owners\' emails, so a key scoped to the register may neither export nor import', async () => {
    const dry = await api('POST', '/api/apps/import/dry-run', {body: FILE, headers: CSV_HEADERS});
    await api('POST', `/api/apps/import?planHash=${dry.body.plan.planHash}`, {body: FILE, headers: CSV_HEADERS});
    const exported = await api('GET', '/api/apps/export');
    expect(exported.status).toBe(200);
    expect(exported.headers.get('content-type')).toBe(CSV_CONTENT_TYPE);
    expect(String(exported.body).split('\r\n')[0]).toMatch(/^name,kind,criticality,category,supplier,/);
    const register = (await createApiKey(t.db, t.workspaceId, 'Register', {scopes: [API_KEY_SCOPE.appsRead, API_KEY_SCOPE.appsWrite]})).key;
    expect((await callApi(register, 'GET', '/api/apps/export')).status).toBe(403);
    expect((await callApi(register, 'POST', '/api/apps/import/dry-run', {body: FILE, headers: CSV_HEADERS})).status).toBe(403);
    expect((await callApi(register, 'POST', `/api/apps/import?planHash=${dry.body.plan.planHash}`, {body: FILE, headers: CSV_HEADERS})).status).toBe(403);
  });

  it('a file that is not UTF-8 is refused as a whole, never read with replaced characters', async () => {
    const latin1 = Buffer.concat([Buffer.from('name,kind,owner_name,owner_email\nCaf'), Buffer.from([0xe9]), Buffer.from(',saas,Blake Backup,blake@example.test')]);
    const answer = await api('POST', '/api/apps/import/dry-run', {body: new Uint8Array(latin1), headers: CSV_HEADERS});
    expect(answer.status).toBe(400);
    expect(answer.body.error).toMatch(/not UTF-8/);
  });
});
