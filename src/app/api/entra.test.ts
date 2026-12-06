import {randomBytes} from 'node:crypto';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APPLICATIONS_REGISTER_SCOPES, PLAN, PLAN_LIMIT_ERROR} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {OPERATOR_ACTOR} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {setWorkspacePlan} from '@/lib/services/plans';
import {CLIENT_ID, CLIENT_SECRET, FIGMA, fakeEntra, signIns, TENANT_APPS, TENANT_ID} from '@/lib/services/test/fake-entra';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** [87] The Entra ID connector through the handlers (PGlite), against the OpenAPI spec and a fake Microsoft. Fictional data only. */

describe('[87] Microsoft Entra ID API', () => {
  let key: string;
  const api = (method: string, url: string, body?: unknown) => callApi(key, method, url, {body});

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    vi.stubGlobal('fetch', fakeEntra(TENANT_APPS, signIns(FIGMA, 14)).send);
    t = await createTestDb();
    key = (await createApiKey(t.db, t.workspaceId, 'Admin script')).key;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('AC1: connecting answers the connection without the secret; the daily job reads Entra ID; accepting a proposal adds the SaaS app', async () => {
    expect((await api('GET', '/api/settings/entra')).body).toEqual({connection: null, isKeySet: true});
    const connected = await api('POST', '/api/settings/entra', {tenantId: TENANT_ID, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET});
    expect(connected.status).toBe(201);
    expect(JSON.stringify(connected.body)).not.toContain(CLIENT_SECRET);

    const daily = await api('POST', '/api/sources/sync');
    expect(daily.body).toEqual({sync: {synced: 0, failed: 0, notRead: 0}, azure: null, entra: {isOk: true, apps: 2, proposed: 2, facts: 0, isCounted: true, error: null}});
    const person = (await api('POST', '/api/people', {name: 'Avery Owner', email: 'avery@example.test'})).body.person;
    const figma = (await api('GET', '/api/changes')).body.changes.proposals.find((proposal: {subjectName: string}) => proposal.subjectName === 'Figma');
    expect(figma).toMatchObject({app: null, subjectDetail: '14 people signed in in the last 30 days'});
    const accepted = await api('POST', `/api/proposals/${figma.id}/decision`, {decision: 'accept', ownerId: person.id});
    expect(accepted.body.proposal).toMatchObject({status: 'accepted', app: {name: 'Figma'}});
    expect((await api('GET', `/api/apps/${accepted.body.proposal.app.id}`)).body.app).toMatchObject({name: 'Figma', kind: 'saas'});

    expect((await api('POST', '/api/settings/entra/disconnect')).body.connection).toMatchObject({isConnected: false, apps: 2, appsInRegister: 1});
    expect((await api('POST', '/api/sources/entra/sync')).body).toEqual({entra: null});
    const scoped = (await createApiKey(t.db, t.workspaceId, 'From Settings', {scopes: [...APPLICATIONS_REGISTER_SCOPES]})).key;
    expect((await callApi(scoped, 'GET', '/api/settings/entra')).status).toBe(403);
  }, 60_000);

  it('[83] on the free plan Entra ID is the one connected source: it is refused beside a token, a token is refused beside it, its secret can be replaced at the limit, and disconnecting makes room', async () => {
    await setWorkspacePlan(t.db, t.workspaceId, PLAN.free, OPERATOR_ACTOR);
    const credentials = {tenantId: TENANT_ID, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET};
    const token = await api('POST', '/api/settings/source-credentials', {label: 'Read-only', token: 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop'});
    const refused = await api('POST', '/api/settings/entra', credentials);
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe(PLAN_LIMIT_ERROR.sources);
    expect((await api('GET', '/api/settings/entra')).body.connection).toBeNull();

    await api('POST', `/api/settings/source-credentials/${token.body.credential.id}/revoke`);
    expect((await api('POST', '/api/settings/entra', credentials)).status).toBe(201);
    const second = await api('POST', '/api/settings/source-credentials', {label: 'Second', token: 'github_pat_11FICTIONAL1111111111_abcdefghijklmnop'});
    expect(second.status).toBe(403);
    expect(second.body.code).toBe(PLAN_LIMIT_ERROR.sources);
    const replaced = await api('POST', '/api/settings/entra', {...credentials, clientSecret: 'Fake~Secret.Value_replaced0123456789ABCD'});
    expect(replaced.status).toBe(201);
    expect(replaced.body.connection.hint).toBe('ABCD');

    await api('POST', '/api/settings/entra/disconnect');
    expect((await api('POST', '/api/settings/source-credentials', {label: 'Third', token: 'github_pat_11FICTIONAL2222222222_abcdefghijklmnop'})).status).toBe(201);
  }, 60_000);
});
