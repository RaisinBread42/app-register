import {randomBytes} from 'node:crypto';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {API_KEY_SCOPE, MEMBER_ROLE, SOURCE_PROVIDER} from '@/lib/constants';
import {callApi as callApiOnce, type RequestOptions} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {appRepositories} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin} from '@/lib/services/users';
import {fakeCodeHosts} from '@/lib/services/test/fake-code-hosts';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

const callApi = (token: string, method: string, url: string, options: RequestOptions = {}) =>
  callApiOnce(token, method, url, {...options, idempotencyKey: options.idempotencyKey ?? (method === 'POST' ? newId() : undefined)});

/**
 * [84] Adversarial, through the routes (PGlite). The builder's decision: "Find and add are Admin only; Members view
 * read-only; agents are refused", and the review tells a Member "Only an Admin can add them: the sources and their links
 * are an Admin's to manage" (D18). Linking a repository (`POST /api/apps/:id/repository`) is Admin only. Fictional data only.
 */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';

describe('[84] adversarial: discovery through the routes', () => {
  let tokens: {admin: string; member: string};
  let workspaceId: string;

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    vi.stubGlobal(
      'fetch',
      fakeCodeHosts([
        {name: 'harbour-bookings', author: 'morgan@example.test', dependencies: {react: '^19.0.0'}},
        {name: 'crew-rota', author: 'nobody@example.test', dependencies: {express: '^5.0.0'}},
      ]).send,
    );
    t = await createTestDb();
    workspaceId = (await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP)).workspaceId;
    await addUser(t.db, workspaceId, {name: 'Riley Member', email: 'riley@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    const token = async (email: string) => (await signIn(t.db, {email, password: PASSWORD})).token;
    tokens = {admin: await token('morgan@example.test'), member: await token('riley@example.test')};
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const connectAndFind = async () => {
    const credential = {provider: SOURCE_PROVIDER.github, label: 'Harbour org', token: 'github_pat_fictional_0123456789abcdef', organization: 'harbour-digital'};
    expect((await callApi(tokens.admin, 'POST', '/api/settings/source-credentials', {body: credential})).status).toBe(201);
    expect((await callApi(tokens.admin, 'POST', '/api/people', {body: {name: 'Morgan Admin', email: 'morgan@example.test'}})).status).toBe(201);
    expect((await callApi(tokens.admin, 'POST', '/api/people', {body: {name: 'Riley Member', email: 'riley@example.test'}})).status).toBe(201);
    expect((await callApi(tokens.admin, 'POST', '/api/discovery/find')).status).toBe(200);
    return (await callApi(tokens.admin, 'GET', '/api/discovery')).body.candidates as {id: string; name: string; guessedOwner: {id: string} | null}[];
  };

  it('ADV84-01 security: a Member cannot add a found repository through the proposal decision route (add is Admin only; linking a repository is Admin only)', async () => {
    const candidates = await connectAndFind();
    const bookings = candidates.find((row) => row.name === 'harbour-bookings')!;
    // The Member is refused the bulk add, as designed...
    expect((await callApi(tokens.member, 'POST', '/api/discovery/add', {body: {items: [{id: bookings.id}]}})).status).toBe(403);
    // ...but the same candidate id, sent to the [85] decision route, adds the app and links the organisation's repository.
    const decided = await callApi(tokens.member, 'POST', `/api/proposals/${bookings.id}/decision`, {body: {decision: 'accept', ownerId: bookings.guessedOwner!.id}});
    const apps = (await callApi(tokens.admin, 'GET', '/api/apps')).body.apps as {name: string}[];
    const linked = await t.db.select().from(appRepositories);
    expect({status: decided.status, apps: apps.map((app) => app.name), linked: linked.length}).toEqual({status: 403, apps: [], linked: 0});
  }, 60_000);

  it('ADV84-02 security: a Member cannot ignore a found repository, which would hide it from the Admin\'s review for good', async () => {
    const candidates = await connectAndFind();
    const rota = candidates.find((row) => row.name === 'crew-rota')!;
    const ignored = await callApi(tokens.member, 'POST', `/api/proposals/${rota.id}/decision`, {body: {decision: 'ignore'}});
    const adminView = (await callApi(tokens.admin, 'GET', '/api/discovery')).body.candidates as {name: string}[];
    // Finding again never brings it back: a candidate is proposed once, ever.
    await callApi(tokens.admin, 'POST', '/api/discovery/find');
    const afterFind = (await callApi(tokens.admin, 'GET', '/api/discovery')).body.candidates as {name: string}[];
    expect({status: ignored.status, review: adminView.map((row) => row.name).sort(), afterFind: afterFind.map((row) => row.name).sort()}).toEqual({
      status: 403,
      review: ['crew-rota', 'harbour-bookings'],
      afterFind: ['crew-rota', 'harbour-bookings'],
    });
  }, 60_000);

  it('ADV84-03 security: a restricted API key (apps:write, refused every Admin-only route) cannot add a found repository and link it either', async () => {
    const candidates = await connectAndFind();
    const bookings = candidates.find((row) => row.name === 'harbour-bookings')!;
    const key = (await createApiKey(t.db, workspaceId, 'CI script', {scopes: [API_KEY_SCOPE.appsRead, API_KEY_SCOPE.appsWrite]})).key;
    expect((await callApi(key, 'POST', '/api/discovery/add', {body: {items: [{id: bookings.id}]}})).status).toBe(403);
    const decided = await callApi(key, 'POST', `/api/proposals/${bookings.id}/decision`, {body: {decision: 'accept', ownerId: bookings.guessedOwner!.id}});
    const linked = await t.db.select().from(appRepositories);
    expect({status: decided.status, linked: linked.length}).toEqual({status: 403, linked: 0});
  }, 60_000);

  it('ADV84-04 a candidate id in upper case (a valid UUID, found by the query) is a 4xx or an add, never a 500', async () => {
    const candidates = await connectAndFind();
    const bookings = candidates.find((row) => row.name === 'harbour-bookings')!;
    const added = await callApi(tokens.admin, 'POST', '/api/discovery/add', {body: {items: [{id: bookings.id.toUpperCase()}]}});
    expect(added.status).toBeLessThan(500);
  }, 60_000);
});
