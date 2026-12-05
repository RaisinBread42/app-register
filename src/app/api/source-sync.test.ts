import {randomBytes} from 'node:crypto';
import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, APPLICATIONS_REGISTER_SCOPES, AUDIT_ACTION} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {auditEvents, sourceCredentials} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApiKey} from '@/lib/services/api-keys';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** [42] Tokens and linked repositories through the handlers (PGlite), against the OpenAPI spec. GitHub is never called here. Fictional data only. */

const TOKEN = 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop';

describe('[42] source tokens and repositories API', () => {
  let key: string;
  const api = (method: string, url: string, body?: unknown, idempotencyKey?: string | null) =>
    callApi(key, method, url, {body, idempotencyKey});

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    // Any call to GitHub fails the test: none is expected here.
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', {status: 401})));
    t = await createTestDb();
    key = (await createApiKey(t.db, t.workspaceId, 'Admin script')).key;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('AC3: a token is answered by its last four characters only, and can be rotated and revoked; a key from Settings is refused', async () => {
    const added = await api('POST', '/api/settings/source-credentials', {label: 'Read-only', token: TOKEN});
    expect(added.status).toBe(201);
    expect(JSON.stringify(added.body)).not.toContain(TOKEN);
    expect(added.body.credential).toMatchObject({hint: 'mnop', isRevoked: false});
    const listed = await api('GET', '/api/settings/source-credentials');
    expect(listed.body).toMatchObject({isKeySet: true, credentials: [{id: added.body.credential.id}]});
    expect((await api('POST', `/api/settings/source-credentials/${added.body.credential.id}/rotate`, {token: `${TOKEN}x`})).body.credential.hint).toBe('nopx');
    expect((await api('POST', `/api/settings/source-credentials/${added.body.credential.id}/revoke`)).body.credential.isRevoked).toBe(true);
    const scoped = (await createApiKey(t.db, t.workspaceId, 'From Settings', {scopes: [...APPLICATIONS_REGISTER_SCOPES]})).key;
    expect((await callApi(scoped, 'GET', '/api/settings/source-credentials')).status).toBe(403);
  }, 60_000);

  it('[53] adding a token without an Idempotency-Key is refused and stores nothing', async () => {
    const refused = await api('POST', '/api/settings/source-credentials', {label: 'Read-only', token: TOKEN}, null);
    expect(refused.status).toBe(400);
    expect(await t.db.select().from(sourceCredentials)).toEqual([]);
  }, 60_000);

  it('[53] adding a token with the same Idempotency-Key twice stores one credential and one audit event', async () => {
    const sameKey = newId();
    const first = await api('POST', '/api/settings/source-credentials', {label: 'Read-only portal', token: TOKEN}, sameKey);
    const retry = await api('POST', '/api/settings/source-credentials', {label: 'Read-only portal', token: TOKEN}, sameKey);
    expect([first.status, retry.status]).toEqual([201, 201]);
    expect(retry.body.credential.id).toBe(first.body.credential.id);
    expect(JSON.stringify(retry.body)).not.toContain(TOKEN);
    const rows = await t.db.select({id: sourceCredentials.id}).from(sourceCredentials).where(eq(sourceCredentials.workspaceId, t.workspaceId));
    const events = await t.db
      .select({action: auditEvents.action})
      .from(auditEvents)
      .where(eq(auditEvents.action, AUDIT_ACTION.sourceCredentialChanged));
    expect({credentials: rows.length, audits: events.length}).toEqual({credentials: 1, audits: 1});
  }, 60_000);

  it('[53] rotating or revoking with the same Idempotency-Key leaves one audit event and the same state', async () => {
    const added = await api('POST', '/api/settings/source-credentials', {label: 'Read-only', token: TOKEN});
    const id = added.body.credential.id as string;
    const rotateKey = newId();
    const rotated = `${TOKEN}y`;
    const firstRotate = await api('POST', `/api/settings/source-credentials/${id}/rotate`, {token: rotated}, rotateKey);
    const retryRotate = await api('POST', `/api/settings/source-credentials/${id}/rotate`, {token: rotated}, rotateKey);
    expect([firstRotate.status, retryRotate.status]).toEqual([200, 200]);
    expect(retryRotate.body.credential.hint).toBe(firstRotate.body.credential.hint);

    const revokeKey = newId();
    const firstRevoke = await api('POST', `/api/settings/source-credentials/${id}/revoke`, undefined, revokeKey);
    const retryRevoke = await api('POST', `/api/settings/source-credentials/${id}/revoke`, undefined, revokeKey);
    expect([firstRevoke.status, retryRevoke.status]).toEqual([200, 200]);
    expect(retryRevoke.body.credential.isRevoked).toBe(true);

    const events = await t.db
      .select({toValue: auditEvents.toValue})
      .from(auditEvents)
      .where(eq(auditEvents.action, AUDIT_ACTION.sourceCredentialChanged));
    expect(events.map((event) => event.toValue).sort()).toEqual(['added', 'revoked', 'rotated']);
  }, 60_000);

  it('AC2: an Admin links a repository and the read is attempted at once; a failed read is answered as a reason, not an error', async () => {
    const owner = (await api('POST', '/api/people', {name: 'Avery Owner', email: 'avery@example.test'})).body.person;
    const app = (await api('POST', '/api/apps', {name: 'Northwind Portal', kind: APP_KIND.inHouse, ownerId: owner.id})).body.app;
    expect((await api('GET', `/api/apps/${app.id}/repository`)).body.repository).toBeNull();
    const credential = (await api('POST', '/api/settings/source-credentials', {label: 'Read-only', token: TOKEN})).body.credential;
    const linked = await api('POST', `/api/apps/${app.id}/repository`, {owner: 'octo-org', name: 'portal', credentialId: credential.id});
    expect(linked.status).toBe(200);
    expect(linked.body.sync).toMatchObject({isOk: false, error: expect.stringMatching(/refused the token/)});
    expect(linked.body.repository).toMatchObject({owner: 'octo-org', name: 'portal', syncError: expect.stringMatching(/refused the token/)});
    expect((await api('POST', `/api/apps/${app.id}/repository`, {owner: 'octo-org', name: '../x', credentialId: credential.id})).status).toBe(400);
    expect((await api('DELETE', `/api/apps/${app.id}/repository`)).status).toBe(204);
    expect((await api('POST', '/api/sources/sync')).body.sync).toEqual({synced: 0, failed: 0, notRead: 0});
  }, 60_000);

  it('without CREDENTIALS_KEY no token can be added, and the list says so', async () => {
    vi.stubEnv('CREDENTIALS_KEY', '');
    expect((await api('GET', '/api/settings/source-credentials')).body.isKeySet).toBe(false);
    const refused = await api('POST', '/api/settings/source-credentials', {label: 'Read-only', token: TOKEN});
    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatch(/CREDENTIALS_KEY/);
  }, 60_000);
});
