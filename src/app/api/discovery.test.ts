import {randomBytes} from 'node:crypto';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {MEMBER_ROLE, PLAN, PLAN_LIMIT_ERROR, SOURCE_PROVIDER} from '@/lib/constants';
import {callApi as callApiOnce, type RequestOptions} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {OPERATOR_ACTOR, SYSTEM_ACTOR} from '@/lib/services/actor';
import {setWorkspacePlan} from '@/lib/services/plans';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin} from '@/lib/services/users';
import {fakeCodeHosts} from '@/lib/services/test/fake-code-hosts';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** Every POST carries a fresh Idempotency-Key. */
const callApi = (token: string, method: string, url: string, options: RequestOptions = {}) =>
  callApiOnce(token, method, url, {...options, idempotencyKey: options.idempotencyKey ?? (method === 'POST' ? newId() : undefined)});
const signedOut = (method: string, url: string, body?: unknown) => callApi('', method, url, {body, key: null});

/** [84] Connect sources and bulk review through the routes (PGlite), answers checked against the OpenAPI spec. Fictional data only. */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';

describe('[84] Discovery API', () => {
  let workspaceId: string;
  let tokens: {admin: string; member: string; otherAdmin: string};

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
    const other = newId();
    await t.db.insert(workspaces).values({id: other, name: 'Fabrikam', slug: 'fabrikam'});
    await addUser(t.db, other, {name: 'Quinn Admin', email: 'quinn@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    const token = async (email: string) => (await signIn(t.db, {email, password: PASSWORD})).token;
    tokens = {admin: await token('morgan@example.test'), member: await token('riley@example.test'), otherAdmin: await token('quinn@example.test')};
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const connectAndFind = async () => {
    const credential = {provider: SOURCE_PROVIDER.github, label: 'Harbour org', token: 'github_pat_fictional_0123456789abcdef', organization: 'harbour-digital'};
    expect((await callApi(tokens.admin, 'POST', '/api/settings/source-credentials', {body: credential})).body.credential).toMatchObject({organization: 'harbour-digital', project: null});
    const people = await callApi(tokens.admin, 'POST', '/api/people', {body: {name: 'Morgan Admin', email: 'morgan@example.test'}});
    expect(people.status).toBe(201);
    const found = await callApi(tokens.admin, 'POST', '/api/discovery/find');
    expect(found.body.outcomes).toEqual([{source: 'github', name: 'harbour-digital', isOk: true, found: 2, proposed: 2, isCapped: false, total: null, error: null}]);
    return (await callApi(tokens.admin, 'GET', '/api/discovery')).body.candidates as {id: string; name: string; guessedOwner: {id: string} | null}[];
  };

  /** An AI agent connected by `approver`, through the device-code flow ([59]). */
  async function agentOf(approver: string): Promise<string> {
    const {userCode, pollToken} = (await signedOut('POST', '/api/agent-connections', {agentName: 'Claude'})).body.request;
    await callApi(approver, 'POST', `/api/agent-connections/requests/${userCode}/decision`, {body: {decision: 'approve'}});
    return (await signedOut('POST', '/api/agent-connections/token', {pollToken})).body.token as string;
  }

  it('AC3: an Admin connects an organisation, finds its repositories and adds the ticked ones in one go; a repeat answers the same counts', async () => {
    const candidates = await connectAndFind();
    const rota = candidates.find((row) => row.name === 'crew-rota')!;
    const bookings = candidates.find((row) => row.name === 'harbour-bookings')!;
    expect(rota.guessedOwner).toBeNull();
    const items = [{id: bookings.id}, {id: rota.id, ownerId: bookings.guessedOwner!.id}];
    const key = newId();
    const added = await callApi(tokens.admin, 'POST', '/api/discovery/add', {body: {items}, idempotencyKey: key});
    expect(added.status).toBe(200);
    expect(added.body).toEqual({import: {added: 2, updated: 0, unchanged: 0, removed: 0}, withoutRepository: []});
    expect((await callApi(tokens.admin, 'POST', '/api/discovery/add', {body: {items}, idempotencyKey: key})).body).toEqual(added.body);
    expect((await callApi(tokens.admin, 'GET', '/api/apps')).body.apps.map((app: {name: string}) => app.name).sort()).toEqual(['crew-rota', 'harbour-bookings']);
    expect((await callApi(tokens.admin, 'GET', '/api/discovery')).body.candidates).toEqual([]);
  }, 60_000);

  it('AC3: on the free plan, adding past 10 applications is a 403 with the plan-limit code, and nothing is added', async () => {
    await setWorkspacePlan(t.db, workspaceId, PLAN.free, OPERATOR_ACTOR);
    const candidates = await connectAndFind();
    for (let index = 1; index <= 9; index += 1) {
      await callApi(tokens.admin, 'POST', '/api/apps', {body: {name: `Existing ${index}`, kind: 'saas', ownerId: candidates[1].guessedOwner?.id ?? candidates[0].guessedOwner!.id}});
    }
    const owner = candidates.find((row) => row.guessedOwner)!.guessedOwner!.id;
    const refused = await callApi(tokens.admin, 'POST', '/api/discovery/add', {body: {items: candidates.map((row) => ({id: row.id, ownerId: owner}))}});
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe(PLAN_LIMIT_ERROR.apps);
    expect((await callApi(tokens.admin, 'GET', '/api/apps')).body.apps).toHaveLength(9);
  }, 60_000);

  it("security: a Member sees what was found but cannot read the sources or add (D18: Admins manage sources and links); an Admin's AI agent cannot add either", async () => {
    const candidates = await connectAndFind();
    expect((await callApi(tokens.member, 'GET', '/api/discovery')).body.candidates).toHaveLength(2);
    expect((await callApi(tokens.member, 'POST', '/api/discovery/find')).status).toBe(403);
    expect((await callApi(tokens.member, 'POST', '/api/discovery/add', {body: {items: [{id: candidates[0].id}]}})).status).toBe(403);
    const agent = await agentOf(tokens.admin);
    expect((await callApi(agent, 'POST', '/api/discovery/add', {body: {items: [{id: candidates[0].id}]}})).status).toBe(403);
    expect((await callApi(agent, 'POST', '/api/discovery/find')).status).toBe(403);
    expect((await callApi(tokens.admin, 'GET', '/api/apps')).body.apps).toEqual([]);
  }, 60_000);

  it("security: another workspace's Admin sees none of this workspace's sources or candidates, and cannot add them", async () => {
    const candidates = await connectAndFind();
    const theirs = (await callApi(tokens.otherAdmin, 'GET', '/api/discovery')).body;
    expect(theirs.candidates).toEqual([]);
    expect(theirs.sources.flatMap((source: {connections: unknown[]}) => source.connections)).toEqual([]);
    expect((await callApi(tokens.otherAdmin, 'POST', '/api/discovery/add', {body: {items: [{id: candidates[0].id}]}})).status).toBe(404);
  }, 60_000);
});
