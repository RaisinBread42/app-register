import {randomBytes} from 'node:crypto';
import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, API_KEY_PURPOSE, MEMBER_ROLE, SOURCE_PROVIDER} from '@/lib/constants';
import {callApi as callApiOnce, type RequestOptions} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {azureConnections, entraConnections, users} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApiKey} from '@/lib/services/api-keys';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin} from '@/lib/services/users';
import {createWorkspace} from '@/lib/services/workspaces';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** [88] Adversarial: GET /api/settings/connected-sources through the handler (PGlite). Who may call it, and that no secret leaves. Fictional data only. */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const TOKEN = 'github_pat_11FICTIONAL0000000000_abcdefghijQRST';
const TENANT = '11111111-2222-4333-8444-555555555555';
const CLIENT = '66666666-7777-4888-9999-aaaaaaaaaaaa';
const AZURE_HINT = 'AzH1';
const ENTRA_HINT = 'EnH2';
const callApi = (token: string, method: string, url: string, options: RequestOptions = {}) =>
  callApiOnce(token, method, url, {...options, idempotencyKey: options.idempotencyKey ?? (method === 'POST' ? newId() : undefined)});
const signedOut = (method: string, url: string, body?: unknown) => callApi('', method, url, {body, key: null});

describe('[88] adversarial: GET /api/settings/connected-sources', () => {
  let admin: string;
  let workspaceId: string;

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    t = await createTestDb();
    ({workspaceId} = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP));
    admin = (await signIn(t.db, {email: 'morgan@example.test', password: PASSWORD})).token;
  });

  afterEach(() => vi.unstubAllEnvs());

  it('ADV88-S1 holds: only an Admin (session or full-access key) reads it; a Member, an Admin\'s AI agent, a deploy key and a restricted key get 403; nothing secret is answered', async () => {
    await callApi(admin, 'POST', '/api/settings/source-credentials', {body: {provider: SOURCE_PROVIDER.github, label: 'Read-only portal token', token: TOKEN}});
    const sealed = {secretCiphertext: 'c2VhbGVk', secretIv: 'aXY=', secretTag: 'dGFn'};
    await t.db.insert(azureConnections).values({id: newId(), workspaceId, tenantId: TENANT, clientId: CLIENT, ...sealed, secretHint: AZURE_HINT, lastAttemptAt: new Date(), lastError: 'Fictional failure'});
    await t.db.insert(entraConnections).values({id: newId(), workspaceId, tenantId: TENANT, clientId: CLIENT, ...sealed, secretHint: ENTRA_HINT});

    const answer = await callApi(admin, 'GET', '/api/settings/connected-sources');
    expect(answer.status).toBe(200);
    const text = JSON.stringify(answer.body);
    for (const secret of [TOKEN, 'QRST', AZURE_HINT, ENTRA_HINT, sealed.secretCiphertext, sealed.secretIv, sealed.secretTag, CLIENT, 'morgan@example.test', 'Morgan Admin']) {
      expect(text, secret).not.toContain(secret);
    }

    await addUser(t.db, workspaceId, {name: 'Sam Member', email: 'sam@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, {name: 'Morgan Admin', keyId: null});
    const member = (await signIn(t.db, {email: 'sam@example.test', password: PASSWORD})).token;
    expect((await callApi(member, 'GET', '/api/settings/connected-sources')).status).toBe(403);

    const {userCode, pollToken} = (await signedOut('POST', '/api/agent-connections', {agentName: 'Claude'})).body.request;
    await callApi(admin, 'POST', `/api/agent-connections/requests/${userCode}/decision`, {body: {decision: 'approve'}});
    const agent = (await signedOut('POST', '/api/agent-connections/token', {pollToken})).body.token as string;
    expect((await callApi(agent, 'GET', '/api/settings/connected-sources')).status).toBe(403);

    const owner = (await callApi(admin, 'POST', '/api/people', {body: {name: 'Avery Owner', email: 'avery@example.test'}})).body.person;
    const appId = (await callApi(admin, 'POST', '/api/apps', {body: {name: 'Harbour Bookings', kind: APP_KIND.inHouse, ownerId: owner.id}})).body.app.id;
    const deployKey = (await callApi(admin, 'POST', '/api/api-keys', {body: {name: 'Bookings pipeline', purpose: API_KEY_PURPOSE.deploys, appId}})).body.apiKey.key;
    expect((await callApi(deployKey, 'GET', '/api/settings/connected-sources')).status).toBe(403);

    expect((await callApi('', 'GET', '/api/settings/connected-sources', {key: null})).status).toBe(401);
  }, 60_000);

  it('ADV88-S2 holds: a full-access key of another workspace sees only its own sources', async () => {
    await callApi(admin, 'POST', '/api/settings/source-credentials', {body: {provider: SOURCE_PROVIDER.github, label: 'Workspace A token', token: TOKEN}});
    const [{id: userId}] = await t.db.select({id: users.id}).from(users).where(eq(users.email, 'morgan@example.test'));
    const other = (await createWorkspace(t.db, userId, 'Harbour Client')).id;
    const otherKey = (await createApiKey(t.db, other, 'Client script')).key;
    const answer = await callApi(otherKey, 'GET', '/api/settings/connected-sources');
    expect(answer.status).toBe(200);
    expect(JSON.stringify(answer.body)).not.toContain('Workspace A token');
  }, 60_000);
});
