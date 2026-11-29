import {beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, APPLICATIONS_REGISTER_SCOPES, CSV_CONTENT_TYPE, CSV_IMPORT_MAX_BYTES} from '@/lib/constants';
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

/**
 * [39] Adversarial: docs/api.md says keys from Settings (scoped to the applications register) "get 403 on every
 * other endpoint (people, ...)". The CSV routes hand those keys the people's emails and let them add people.
 * Fictional data only.
 */
describe('[39] adversarial: CSV routes and the people scope rule', () => {
  let settingsKey: string;

  beforeEach(async () => {
    t = await createTestDb();
    const avery = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    await createApp(t.db, t.workspaceId, {name: 'Northwind Portal', kind: APP_KIND.saas, ownerId: avery.id});
    settingsKey = (await createApiKey(t.db, t.workspaceId, 'From Settings', {scopes: [...APPLICATIONS_REGISTER_SCOPES]})).key;
  });

  it('a key from Settings, refused the people list, cannot read the people\'s emails through the export either', async () => {
    expect((await callApi(settingsKey, 'GET', '/api/people')).status).toBe(403);
    const exported = await callApi(settingsKey, 'GET', '/api/apps/export');
    expect(exported.status).toBe(403);
  });

  it('a key from Settings, refused adding a person, cannot add one through the import either', async () => {
    expect((await callApi(settingsKey, 'POST', '/api/people', {body: {name: 'Drew Added', email: 'drew@example.test'}})).status).toBe(403);
    const file = ['name,kind,owner_name,owner_email', 'Ledgerline,in_house,Drew Added,drew@example.test'].join('\n');
    const headers = {'content-type': CSV_CONTENT_TYPE};
    const dry = await callApi(settingsKey, 'POST', '/api/apps/import/dry-run', {body: file, headers});
    const commit = dry.status === 200 ? await callApi(settingsKey, 'POST', `/api/apps/import?planHash=${dry.body.plan.planHash}`, {body: file, headers}) : dry;
    expect(commit.status).toBe(403);
  });

  it('AC1: a file over the size limit is refused with the limit the docs and the dialog state (1 MB)', async () => {
    const big = `name,kind,owner_email\n${'x'.repeat(CSV_IMPORT_MAX_BYTES)}`;
    const fullKey = (await createApiKey(t.db, t.workspaceId, 'Unrestricted')).key;
    const answer = await callApi(fullKey, 'POST', '/api/apps/import/dry-run', {body: big, headers: {'content-type': CSV_CONTENT_TYPE}});
    expect(answer.status).toBe(400);
    expect(answer.body.error).toMatch(/\b1 MB\b/);
  });

  it('the dry run does not tell a Settings key which emails belong to someone in People', async () => {
    const probe = (email: string) => ['name,kind,owner_email', `Probe,saas,${email}`].join('\n');
    const headers = {'content-type': CSV_CONTENT_TYPE};
    const known = await callApi(settingsKey, 'POST', '/api/apps/import/dry-run', {body: probe('avery@example.test'), headers});
    const unknown = await callApi(settingsKey, 'POST', '/api/apps/import/dry-run', {body: probe('nobody@example.test'), headers});
    expect([known.status, unknown.status]).toEqual([403, 403]);
  });
});
