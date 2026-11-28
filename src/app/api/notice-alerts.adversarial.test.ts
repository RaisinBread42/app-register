import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APPLICATIONS_REGISTER_SCOPES} from '@/lib/constants';
import {openApiSpec} from '@/lib/api/openapi';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {newId} from '@/lib/db/ids';
import {createApiKey} from '@/lib/services/api-keys';
import * as notificationSettings from '@/app/api/settings/notifications/route';
import * as send from '@/app/api/notice-alerts/send/route';

/** ADV35: the [35] routes called directly, so an undocumented status is visible rather than hidden by the schema check. */

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

describe('ADV35 notice-alert routes, adversarial', () => {
  let key: string;
  beforeEach(async () => {
    t = await createTestDb();
    key = (await createApiKey(t.db, t.workspaceId, 'Adversarial client')).key;
  });
  afterEach(() => vi.restoreAllMocks());

  const patch = (body: unknown) =>
    notificationSettings.PATCH(
      new Request('http://localhost/api/settings/notifications', {method: 'PATCH', headers: {authorization: `Bearer ${key}`, 'content-type': 'application/json'}, body: JSON.stringify(body)}),
    );

  it('ADV35-17: PATCH extraRecipientIds with a value that is not a person id is a 400, not a 500', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await patch({extraRecipientIds: ['not-a-uuid']});
    expect(response.status).toBe(400);
  });

  it('ADV35-18: PATCH with 70 000 extra recipient ids is refused as a 400, not a 500', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await patch({extraRecipientIds: Array.from({length: 70_000}, () => newId())});
    expect(response.status).toBe(400);
  });

  it('ADV35-19: the 403 a Settings-scoped key gets from POST /api/notice-alerts/send is in the OpenAPI spec', async () => {
    const scoped = (await createApiKey(t.db, t.workspaceId, 'Scoped', {scopes: APPLICATIONS_REGISTER_SCOPES})).key;
    const response = await send.POST(new Request('http://localhost/api/notice-alerts/send', {method: 'POST', headers: {authorization: `Bearer ${scoped}`}}));
    const documented = Object.keys(openApiSpec.paths['/api/notice-alerts/send'].post.responses);
    expect(documented).toContain(String(response.status));
  });
});
