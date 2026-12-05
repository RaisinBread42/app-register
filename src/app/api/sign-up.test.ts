import {randomBytes} from 'node:crypto';
import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  API_HEADER,
  APP_KIND,
  COGNITO_SIGNED_IN_AS_MINUTES,
  ENV,
  INVITATION_RATE_LIMIT,
  MEMBER_ROLE,
  MS_PER_SECOND,
  PLAN,
  WORKSPACE_CREATE_RATE_LIMIT,
  WORKSPACE_CREATE_RATE_LIMIT_TOTAL,
} from '@/lib/constants';
import {callApi as callApiOnce, type RequestOptions} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {users, workspaceInvitations, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApiKey} from '@/lib/services/api-keys';
import {createApp} from '@/lib/services/apps';
import {createPerson} from '@/lib/services/people';
import {signInReference} from '@/lib/services/sign-in-reference';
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
 * creation is rate limited (AC3), invitations are joined only with the invitee's click (AC2), nobody unauthenticated
 * creates a workspace, and someone with no workspace reaches no workspace's data before they start or join one.
 * Fictional people, example.test and documentation addresses only.
 */

const PASSWORD = 'a long enough password';
const COGNITO_ENV = {
  [ENV.authProvider]: 'cognito',
  [ENV.cognitoRegion]: TEST_COGNITO.region,
  [ENV.cognitoUserPoolId]: TEST_COGNITO.userPoolId,
  [ENV.cognitoClientId]: TEST_COGNITO.clientId,
  [ENV.cognitoDomain]: TEST_COGNITO.domain,
  [ENV.appPublicUrl]: 'https://app-register.example.test',
  // [111] Seals the sign-in page's reference.
  [ENV.credentialsKey]: randomBytes(32).toString('base64'),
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

  /** Someone signs in with Cognito from `address`, choosing an invitation to join or a workspace to start, or neither. */
  function signUp(who: string, address: string, workspaceName?: unknown, invitationId?: string) {
    const code = `code-${newId()}`;
    const nonce = `nonce-${newId()}`;
    cognito.issue(code, VERIFIER, signedToken(idClaims({sub: `sub-${who}`, email: `${who}@example.test`, nonce})));
    return callApi('', 'POST', '/api/sessions/cognito', {key: null, headers: from(address), body: {code, codeVerifier: VERIFIER, nonce, workspaceName, invitationId}});
  }

  const workspaceCount = async () => (await t.db.select({id: workspaces.id}).from(workspaces)).length;
  const createAsMorgan = (address: string, name: unknown, idempotencyKey?: string) =>
    callApi(morganToken, 'POST', '/api/workspaces', {headers: from(address), body: {name}, idempotencyKey});
  const invite = (token: string, email: string, role: string = MEMBER_ROLE.member) => callApi(token, 'POST', '/api/workspace/invitations', {body: {email, role}});
  /** The person starts another workspace and moves their session into it. */
  async function startAnother(token: string, address: string, name: string) {
    const made = await callApi(token, 'POST', '/api/workspaces', {headers: from(address), body: {name}});
    expect((await callApi(token, 'POST', `/api/workspaces/${made.body.workspace.id}/switch`)).status).toBe(200);
  }

  it('AC3: workspace creation is rate limited per person and per visitor address (the last X-Forwarded-For entry), with a 429 and Retry-After', async () => {
    // Per address: sign-ups from one address, whatever the client puts before it.
    for (let index = 0; index < WORKSPACE_CREATE_RATE_LIMIT; index += 1) {
      expect((await signUp(`riley${index}`, '198.51.100.30', `Riley ${index} Consulting`)).status).toBe(201);
    }
    const fromSameAddress = await signUp('sam', '198.51.100.30', 'Sam Consulting');
    expect(fromSameAddress.status).toBe(429);
    expect(Number(fromSameAddress.headers.get(API_HEADER.retryAfter))).toBeGreaterThan(0);
    expect((await signUp('sasha', '198.51.100.31', 'Sasha Consulting')).status).toBe(201);

    // Per person: a signed-in Admin making workspaces from different addresses, with local sign-in too ([111] AC4).
    vi.stubEnv(ENV.authProvider, 'local');
    for (let index = 0; index < WORKSPACE_CREATE_RATE_LIMIT; index += 1) {
      expect((await createAsMorgan(`198.51.100.${40 + index}`, `Client ${index}`)).status).toBe(201);
    }
    const before = await workspaceCount();
    const oneMore = await createAsMorgan('198.51.100.99', 'One too many');
    expect(oneMore.status).toBe(429);
    expect(oneMore.body.error).toMatch(/Too many workspaces/);
    expect(await workspaceCount()).toBe(before);
  });

  it('only workspaces actually made count: refused names (a line separator too) and a repeated request cost nothing, and a repeat at the limit answers with the first', async () => {
    for (const name of ['   ', 'Acme\tLtd', 'Acme\u2028Ltd', 'Acme\u2029Ltd', 'A'.repeat(81)]) {
      for (const attempt of [1, 2]) {
        expect((await createAsMorgan(`198.51.100.${attempt}`, name)).status).toBe(400);
      }
    }
    for (let index = 0; index < WORKSPACE_CREATE_RATE_LIMIT - 1; index += 1) {
      expect((await createAsMorgan(`198.51.100.${40 + index}`, `Client ${index}`)).status).toBe(201);
    }
    const key = newId();
    const tenth = await createAsMorgan('198.51.100.60', 'Tenth', key);
    expect(tenth.status).toBe(201);

    // The browser sends the same Create again (a lost answer): the first workspace, not a 429, and nothing new.
    const before = await workspaceCount();
    const repeat = await createAsMorgan('198.51.100.61', 'Tenth', key);
    expect([repeat.status, repeat.body.workspace.id, await workspaceCount()]).toEqual([201, tenth.body.workspace.id, before]);
    expect((await createAsMorgan('198.51.100.62', 'Eleventh')).status).toBe(429);
  });

  it(`once everyone together made ${WORKSPACE_CREATE_RATE_LIMIT_TOTAL} workspaces in the hour, a sign-up (someone in no workspace) gets a 429, from anywhere, and people already in a workspace still create theirs`, async () => {
    const recently = new Date(Date.now() - 10 * 60_000);
    const bulk = Array.from({length: WORKSPACE_CREATE_RATE_LIMIT_TOTAL - (await workspaceCount())}, (_, index) => ({
      id: newId(),
      name: `Bulk ${index}`,
      slug: `bulk-${index}`,
      createdAt: recently,
    }));
    await t.db.insert(workspaces).values(bulk);

    const signUpRefused = await signUp('casey', '203.0.113.77', 'Casey Consulting');
    expect(signUpRefused.status).toBe(429);
    expect(Number(signUpRefused.headers.get(API_HEADER.retryAfter))).toBeGreaterThan(0);
    expect(signUpRefused.body.error).toMatch(/try again later/);
    expect(await workspaceCount()).toBe(WORKSPACE_CREATE_RATE_LIMIT_TOTAL);

    // Morgan, a customer already in a workspace, is never held up by a burst of sign-ups.
    expect((await createAsMorgan('203.0.113.78', 'Contoso North')).status).toBe(201);
    expect(await workspaceCount()).toBe(WORKSPACE_CREATE_RATE_LIMIT_TOTAL + 1);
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
    expect(noWorkspace.body).toEqual({error: expect.stringMatching(/not in any workspace yet/), code: 'no-workspace', email: 'quinn@example.test', invitations: [], reference: expect.any(String)});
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

  it('security (ADV111-8): a stranger who signs up and invites someone does not get them by their signing in; they join only with their own click', async () => {
    const mallory = await signUp('mallory', '198.51.100.66', 'Northwind IT (official)');
    expect(mallory.status).toBe(201);
    const invited = await callApi(mallory.body.token, 'POST', '/api/workspace/invitations', {body: {email: 'casey@example.test', role: MEMBER_ROLE.admin}});
    expect(invited.status).toBe(201);

    // Casey signs up on their own, never having heard of Mallory: offered the invitation, in nothing.
    const casey = await signUp('casey', '198.51.100.67');
    const malloryMembers = async () => JSON.stringify((await callApi(mallory.body.token, 'GET', '/api/users')).body);

    expect(casey.status).toBe(403);
    expect(casey.body.invitations).toEqual([{id: invited.body.invitation.id, workspaceName: 'Northwind IT (official)', role: MEMBER_ROLE.admin, invitedBy: 'mallory', inviterDomain: 'example.test'}]);
    expect(casey.body.token).toBeUndefined();
    expect(await malloryMembers()).not.toContain('casey@example.test');

    // Only Casey's Join (the invitation riding Casey's next sign-in) puts Casey there.
    const joined = await signUp('casey', '198.51.100.67', undefined, invited.body.invitation.id);
    expect([joined.status, joined.body.workspace.name]).toEqual([201, 'Northwind IT (official)']);
    expect(await malloryMembers()).toContain('casey@example.test');
  });

  it('security (R1-1): a stranger cannot hide a real invitation: every open one is offered, newest first, each with who sent it and no email', async () => {
    const mallory = (await signUp('mallory', '198.51.100.80', 'Spam 0')).body.token as string;
    expect((await invite(mallory, 'casey@example.test')).status).toBe(201);
    for (let index = 1; index < 5; index += 1) {
      await startAnother(mallory, `198.51.100.${80 + index}`, `Spam ${index}`);
      expect((await invite(mallory, 'casey@example.test')).status).toBe(201);
    }
    // Later, Casey's real employer invites Casey.
    const avery = (await signUp('avery', '198.51.100.90', 'Contoso Real')).body.token as string;
    expect((await invite(avery, 'casey@example.test')).status).toBe(201);

    const casey = await signUp('casey', '198.51.100.91');

    expect(casey.status).toBe(403);
    const offered = (casey.body.invitations as {workspaceName: string; invitedBy: string}[]).map((invitation) => `${invitation.workspaceName} from ${invitation.invitedBy}`);
    expect(offered).toEqual(['Contoso Real from avery', 'Spam 4 from mallory', 'Spam 3 from mallory', 'Spam 2 from mallory', 'Spam 1 from mallory', 'Spam 0 from mallory']);
    // The sign-in page lists them again, all of them, by the reference the refusal carries.
    const listed = await callApi('', 'POST', '/api/sessions/cognito/invitations', {key: null, body: {reference: casey.body.reference}});
    expect(listed.body.invitations).toEqual(casey.body.invitations);
    expect(JSON.stringify(casey.body.invitations)).not.toMatch(/@example\.test/);
  });

  it(`security (R2-1): the reference a no-workspace sign-in gives lists that person's email and invitations, fresh each time, for ${COGNITO_SIGNED_IN_AS_MINUTES} minutes; a changed, made-up or ended one is a 401`, async () => {
    const quinn = await signUp('quinn', '198.51.100.52');
    const [{id: quinnId}] = await t.db.select({id: users.id}).from(users).where(eq(users.email, 'quinn@example.test'));
    const list = (reference: unknown) => callApi('', 'POST', '/api/sessions/cognito/invitations', {key: null, body: {reference}});
    expect((await list(quinn.body.reference)).body).toEqual({email: 'quinn@example.test', invitations: []});

    // An invitation made after the sign-in is listed the next time the page asks.
    const invited = (await invite(morganToken, 'quinn@example.test')).body.invitation;
    expect((await list(quinn.body.reference)).body.invitations.map((invitation: {id: string}) => invitation.id)).toEqual([invited.id]);

    const [iv, tag, ciphertext] = (quinn.body.reference as string).split('.');
    const changed = [iv, tag, `${ciphertext.startsWith('A') ? 'B' : 'A'}${ciphertext.slice(1)}`].join('.');
    const ended = signInReference(quinnId, new Date(Date.now() - (COGNITO_SIGNED_IN_AS_MINUTES * 60 + 1) * MS_PER_SECOND));
    const answers = await Promise.all([changed, ended, `${iv}.${tag}`, quinnId, '', undefined].map(async (reference) => (await list(reference)).status));
    expect(answers).toEqual([401, 401, 401, 401, 401, 401]);
    vi.stubEnv(ENV.authProvider, 'local');
    expect((await list(quinn.body.reference)).status).toBe(404);
  });

  it(`security: one person sends at most ${INVITATION_RATE_LIMIT} invitations an hour, in all their workspaces together; the next is a 429 and is not made, and others still invite`, async () => {
    const mallory = (await signUp('mallory', '198.51.100.80', 'Spam 0')).body.token as string;
    for (let index = 0; index < INVITATION_RATE_LIMIT; index += 1) {
      if (index === INVITATION_RATE_LIMIT / 2) {
        await startAnother(mallory, '198.51.100.81', 'Spam 1');
      }
      expect((await invite(mallory, `target${index}@example.test`)).status).toBe(201);
    }

    const oneMore = await invite(mallory, 'one-more@example.test');

    expect(oneMore.status).toBe(429);
    expect(oneMore.body.error).toMatch(/Too many invitations/);
    expect(Number(oneMore.headers.get(API_HEADER.retryAfter))).toBeGreaterThan(0);
    expect(await t.db.select().from(workspaceInvitations).where(eq(workspaceInvitations.email, 'one-more@example.test'))).toEqual([]);
    expect((await invite(morganToken, 'one-more@example.test')).status).toBe(201);
  });

  it('AC2: someone who already has a workspace sees a new invitation and joins it with one click; nobody else can use it, nor a used or revoked one', async () => {
    const quinn = (await signUp('quinn', '198.51.100.70', 'Quinn Consulting')).body.token as string;
    const riley = (await signUp('riley', '198.51.100.71', 'Riley Consulting')).body.token as string;
    const forQuinn = (await callApi(morganToken, 'POST', '/api/workspace/invitations', {body: {email: 'quinn@example.test', role: MEMBER_ROLE.member}})).body.invitation;
    const revoked = (await callApi(morganToken, 'POST', '/api/workspace/invitations', {body: {email: 'riley@example.test', role: MEMBER_ROLE.admin}})).body.invitation;
    await callApi(morganToken, 'POST', `/api/workspace/invitations/${revoked.id}/revoke`);
    const apiKey = (await createApiKey(t.db, contosoId, 'Script')).key;
    const accept = (token: string, id: string) => callApi(token, 'POST', `/api/invitations/${id}/accept`);

    // Offered only to its invitee; nothing is joined until they choose it.
    // Morgan signed in with a password: an email an Admin typed is no proof, so no domain is shown for it.
    expect((await callApi(quinn, 'GET', '/api/invitations')).body.invitations).toEqual([{id: forQuinn.id, workspaceName: 'Contoso', role: MEMBER_ROLE.member, invitedBy: 'Morgan Admin', inviterDomain: null}]);
    expect((await callApi(riley, 'GET', '/api/invitations')).body.invitations).toEqual([]);
    expect((await callApi(quinn, 'GET', '/api/workspaces')).body.workspaces).toHaveLength(1);
    // Someone else's, a revoked one, a made-up one, or with an API key: refused, and nothing is joined.
    expect([(await accept(riley, forQuinn.id)).status, (await accept(riley, revoked.id)).status, (await accept(riley, newId())).status]).toEqual([404, 404, 404]);
    expect((await accept(apiKey, forQuinn.id)).status).toBe(403);

    const joined = await accept(quinn, forQuinn.id);
    expect([joined.status, joined.body.workspace]).toEqual([200, {id: contosoId, name: 'Contoso'}]);
    expect((await callApi(quinn, 'POST', `/api/workspaces/${contosoId}/switch`)).body.workspace.name).toBe('Contoso');
    expect((await callApi(quinn, 'GET', '/api/sessions/current')).body.user.role).toBe(MEMBER_ROLE.member);
    // Used: no longer offered, and joining again is the same 404.
    expect((await callApi(quinn, 'GET', '/api/invitations')).body.invitations).toEqual([]);
    expect((await accept(quinn, forQuinn.id)).status).toBe(404);
  });
});
