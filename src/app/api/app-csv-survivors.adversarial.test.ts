import {beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, CSV_CONTENT_TYPE, CSV_IMPORT_MAX_BYTES} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApiKey} from '@/lib/services/api-keys';
import {createApp} from '@/lib/services/apps';
import {createPerson} from '@/lib/services/people';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** [39] Adversarial attacks that the change survived (kept as evidence for the report). Fictional data only. */
describe('[39] adversarial survivors: CSV routes', () => {
  let key: string;
  let otherKey: string;
  const headers = {'content-type': CSV_CONTENT_TYPE};
  const FILE = ['name,kind,supplier,owner_email', 'Northwind Portal,saas,Contoso,avery@example.test', 'Ledgerline,in_house,,avery@example.test'].join('\n');

  beforeEach(async () => {
    t = await createTestDb();
    const avery = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    await createApp(t.db, t.workspaceId, {name: 'Northwind Portal', kind: APP_KIND.saas, vendor: 'Contoso', ownerId: avery.id, description: 'Kept'});
    key = (await createApiKey(t.db, t.workspaceId, 'Full')).key;
    const other = await t.client.query<{id: string}>(`insert into workspaces (id, name, slug) values (gen_random_uuid(), 'Other', 'other') returning id`);
    otherKey = (await createApiKey(t.db, other.rows[0].id, 'Other workspace')).key;
  });

  it('the same Idempotency-Key with another file, or another plan, is a 422; the plan hash binds the duplicate choice', async () => {
    const dry = await callApi(key, 'POST', '/api/apps/import/dry-run?onDuplicate=update', {body: FILE, headers});
    const url = `/api/apps/import?onDuplicate=update&planHash=${dry.body.plan.planHash}`;
    expect((await callApi(key, 'POST', `/api/apps/import?onDuplicate=skip&planHash=${dry.body.plan.planHash}`, {body: FILE, headers})).status).toBe(400);
    const first = await callApi(key, 'POST', url, {body: FILE, headers, idempotencyKey: 'k1'});
    expect(first.body).toEqual({import: {added: 1, updated: 1, unchanged: 0, removed: 0}});
    expect((await callApi(key, 'POST', url, {body: `${FILE}\nExtra,saas,,avery@example.test`, headers, idempotencyKey: 'k1'})).status).toBe(422);
    expect((await callApi(key, 'POST', `${url}x`, {body: FILE, headers, idempotencyKey: 'k1'})).status).toBe(422);
  });

  it('a file over the limit is refused by the API itself, and another workspace never sees or matches these apps', async () => {
    const big = `name,kind,owner_email\n${'x'.repeat(CSV_IMPORT_MAX_BYTES)}`;
    expect((await callApi(key, 'POST', '/api/apps/import/dry-run', {body: big, headers})).status).toBe(400);
    const other = await callApi(otherKey, 'POST', '/api/apps/import/dry-run?onDuplicate=update', {body: FILE, headers});
    expect(other.body.plan.rows.map((row: {action: string}) => row.action)).toEqual(['error', 'error']);
    expect(String((await callApi(otherKey, 'GET', '/api/apps/export')).body)).not.toContain('Northwind');
  });
});
