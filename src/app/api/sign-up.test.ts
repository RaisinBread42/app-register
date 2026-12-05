import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {API_HEADER, APP_KIND, ENV, MEMBER_ROLE, PLAN, WORKSPACE_CREATE_RATE_LIMIT} from '@/lib/constants';
import {callApi as callApiOnce, type RequestOptions} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApiKey} from '@/lib/services/api-keys';
import {createApp} from '@/lib/services/apps';
import {createPerson} from '@/lib/services/people';
import {signIn} from '@/lib/services/sessions';
import {fakeCognito, idClaims, signedToken, TEST_COGNITO, type FakeCognito} from '@/lib/services/test/fake-cognito';
import {createFirstAdmin} from '@/lib/services/users';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/**
 * [111] Sign-up through the API, against a fake Cognito (PGlite; answers checked against the OpenAPI spec): workspace
 * creation is rate limited (AC3), nobody unauthenticated creates one, and someone with no workspace reaches no
 * workspace's data before they start their own. Fictional people, example.test and documentation addresses only.
 */

const PASSWORD = 'a long enough password';
const COGNITO_ENV = {
  [ENV.authProvider]: 'cognito',
  [ENV.cognitoRegion]: TEST_COGNITO.region,
  [ENV.cognitoUserPoolId]: TEST_COGNITO.userPoolId,
  [ENV.cognitoClientId]: TEST_COGNITO.clientId,
  [ENV.cognitoDomain]: TEST_COGNITO.domain,
  [ENV.appPublicUrl]: 'https://app-register.example.test',
};
const VERIFIER = 'a-pkce-verifier-of-enough-length-0123456789';

const callApi = (token: string, method: string, url: string, options: RequestOptions = {}) =>
  callApiOnce(token, method, url, {...options, idempotencyKey: options.idempotencyKey ?? newId()});
/** The ingress appends the visitor's address last; anything before it is whatever the client sent. */
const from = (address: string) => ({[API_HEADER.forwardedFor]: `203.0.113.250, ${address}`});

describe('[111] sign-up through the API', () => {
  let cognito: FakeCognito;
  let contosoId: string;
  let morganToken: string;

  beforeEach(async () => {
    t = await createTestDb();
    contosoId = (await createFirstAdmin(t.db, {setupPassword: 'setup', name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, 'setup')).workspaceId;
    await t.db.update(workspaces).set({name: 'Contoso'}).where(eq(workspaces.id, contosoId));
    morganToken = (await signIn(t.db, {email: 'morgan@example.test', password: PASSWORD})).token;
    Object.entries(COGNITO_ENV).forEach(([name, value]) => vi.stubEnv(name, value));
    cognito = fakeCognito();
    vi.stubGlobal('fetch', cognito.fetch);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  /** Someone new signs in with Cognito from `address`, naming a workspace to start or not. */
  function signUp(who: string, address: string, workspaceName?: string) {
    const code = `code-${newId()}`;
    const nonce = `nonce-${newId()}`;
    cognito.issue(code, VERIFIER, signedToken(idClaims({sub: `sub-${who}`, email: `${who}@example.test`, nonce})));
    return callApi('', 'POST', '/api/sessions/cognito', {key: null, headers: from(address), body: {code, codeVerifier: VERIFIER, nonce, workspaceName}});
  }

  const workspaceCount = async () => (await t.db.select({id: workspaces.id}).from(workspaces)).length;

  it('AC3: workspace creation is rate limited per person and per visitor address (the last X-Forwarded-For entry), with a 429 and Retry-After', async () => {
    // Per address: sign-ups from one address, whatever the client puts before it.
    for (let index = 0; index < WORKSPACE_CREATE_RATE_LIMIT; index += 1) {
      expect((await signUp(`riley${index}`, '198.51.100.30', `Riley ${index} Consulting`)).status).toBe(201);
    }
    const fromSameAddress = await signUp('sam', '198.51.100.30', 'Sam Consulting');
    expect(fromSameAddress.status).toBe(429);
    expect(Number(fromSameAddress.headers.get(API_HEADER.retryAfter))).toBeGreaterThan(0);
    expect((await signUp('sasha', '198.51.100.31', 'Sasha Consulting')).status).toBe(201);

    // Per person: a signed-in Admin making workspaces from different addresses.
    for (let index = 0; index < WORKSPACE_CREATE_RATE_LIMIT; index += 1) {
      expect((await callApi(morganToken, 'POST', '/api/workspaces', {headers: from(`198.51.100.${40 + index}`), body: {name: `Client ${index}`}})).status).toBe(201);
    }
    const before = await workspaceCount();
    const oneMore = await callApi(morganToken, 'POST', '/api/workspaces', {headers: from('198.51.100.99'), body: {name: 'One too many'}});
    expect(oneMore.status).toBe(429);
    expect(oneMore.body.error).toMatch(/Too many workspaces/);
    expect(await workspaceCount()).toBe(before);
  });

  it('security: nobody unauthenticated creates a workspace: no token, an API key, or a Cognito code that does not verify', async () => {
    const before = await workspaceCount();
    const apiKey = (await createApiKey(t.db, contosoId, 'Script')).key;
    const forgedCode = `code-${newId()}`;
    cognito.issue(forgedCode, 'another-verifier', signedToken(idClaims({sub: 'sub-mallory', email: 'mallory@example.test', nonce: 'n'})));

    const calls = await Promise.all([
      callApi('', 'POST', '/api/workspaces', {key: null, body: {name: 'Mallory Ltd'}}),
      callApi(apiKey, 'POST', '/api/workspaces', {body: {name: 'Mallory Ltd'}}),
      callApi('', 'POST', '/api/sessions/cognito', {key: null, body: {code: forgedCode, codeVerifier: VERIFIER, nonce: 'n', workspaceName: 'Mallory Ltd'}}),
      callApi('', 'POST', '/api/sessions/cognito', {key: null, body: {code: 'never-issued', codeVerifier: VERIFIER, nonce: 'n', workspaceName: 'Mallory Ltd'}}),
    ]);

    expect(calls.map((call) => call.status)).toEqual([401, 403, 401, 401]);
    expect(await workspaceCount()).toBe(before);
  });

  it('security: someone in no workspace reaches no workspace data before starting one; naming theirs like an existing one gives them a new, empty one', async () => {
    const owner = await createPerson(t.db, contosoId, {name: 'Avery Owner', email: 'avery@example.test'});
    await createApp(t.db, contosoId, {name: 'Contoso Payroll', kind: APP_KIND.saas, ownerId: owner.id});

    const noWorkspace = await signUp('quinn', '198.51.100.50');
    expect(noWorkspace.status).toBe(403);
    expect(noWorkspace.body).toEqual({error: expect.stringMatching(/not in any workspace yet/), code: 'no-workspace', email: 'quinn@example.test'});
    expect(noWorkspace.body.token).toBeUndefined();

    const started = await signUp('quinn', '198.51.100.50', 'Contoso');
    expect(started.status).toBe(201);
    const token = started.body.token as string;
    expect(started.body.workspace).toEqual({id: expect.any(String), name: 'Contoso'});
    expect(started.body.workspace.id).not.toBe(contosoId);
    const [own] = await t.db.select({plan: workspaces.plan}).from(workspaces).where(eq(workspaces.id, started.body.workspace.id));
    expect(own.plan).toBe(PLAN.free);
    expect((await callApi(token, 'GET', '/api/sessions/current')).body.user.role).toBe(MEMBER_ROLE.admin);
    expect((await callApi(token, 'GET', '/api/apps')).body.apps).toEqual([]);
    expect((await callApi(token, 'GET', '/api/workspaces')).body.workspaces).toEqual([{id: started.body.workspace.id, name: 'Contoso', role: MEMBER_ROLE.admin}]);
    expect((await callApi(token, 'POST', `/api/workspaces/${contosoId}/switch`)).status).toBe(404);
  });
});
