import {beforeEach, describe, expect, it, vi} from 'vitest';
import {API_KEY_SCOPE, APP_KIND, MEMBER_ROLE, PERSON_STATUS} from '@/lib/constants';
import {callApi as callApiOnce, type RequestOptions} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin} from '@/lib/services/users';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** [79] Adversarial: who reaches the new access and leaver routes. Fictional data only. */

const callApi = (token: string, method: string, url: string, options: RequestOptions = {}) =>
  callApiOnce(token, method, url, {...options, idempotencyKey: options.idempotencyKey ?? (method === 'POST' || method === 'PATCH' ? newId() : undefined)});
const signedOut = (method: string, url: string, body?: unknown) => callApi('', method, url, {body, key: null});

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';

describe('[79] adversarial: access and leaver routes', () => {
  let tokens: {admin: string; member: string};
  let workspaceId: string;
  let portal: string;
  let lee: string;
  let avery: string;

  async function connect(approver: string): Promise<string> {
    const {userCode, pollToken} = (await signedOut('POST', '/api/agent-connections', {agentName: 'Claude'})).body.request;
    expect((await callApi(approver, 'POST', `/api/agent-connections/requests/${userCode}/decision`, {body: {decision: 'approve'}})).status).toBe(200);
    return (await signedOut('POST', '/api/agent-connections/token', {pollToken})).body.token as string;
  }

  beforeEach(async () => {
    t = await createTestDb();
    workspaceId = (await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP)).workspaceId;
    await addUser(t.db, workspaceId, {name: 'Riley Member', email: 'riley@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    const token = async (email: string) => (await signIn(t.db, {email, password: PASSWORD})).token;
    tokens = {admin: await token('morgan@example.test'), member: await token('riley@example.test')};
    lee = (await callApi(tokens.admin, 'POST', '/api/people', {body: {name: 'Lee Leaver', email: 'lee@example.test'}})).body.person.id;
    avery = (await callApi(tokens.admin, 'POST', '/api/people', {body: {name: 'Avery Owner', email: 'avery@example.test'}})).body.person.id;
    portal = (await callApi(tokens.admin, 'POST', '/api/apps', {body: {name: 'Customer Portal', kind: APP_KIND.saas, ownerId: avery}})).body.app.id;
    expect((await callApi(tokens.admin, 'POST', `/api/apps/${portal}/access`, {body: {personId: lee}})).status).toBe(201);
    expect((await callApi(tokens.admin, 'PATCH', `/api/people/${lee}`, {body: {status: PERSON_STATUS.left, leftOn: '2026-11-01'}})).status).toBe(200);
  }, 60_000);

  it('ADV79-7 D23: an AI agent\'s session is refused the list of people who have left, as GET /api/people?status=left refuses it', async () => {
    const agent = await connect(tokens.member);
    expect((await callApi(agent, 'GET', '/api/people?status=left')).status).toBe(403);
    const leavers = await callApi(agent, 'GET', '/api/leavers');
    // gap-analysis D23: the agent session has "nothing Admin only (nor the list of people who have left)".
    expect({status: leavers.status, leaked: JSON.stringify(leavers.body).includes('Lee Leaver')}).toEqual({status: 403, leaked: false});
  }, 60_000);

  it('ADV79-8 A01: agents and restricted keys — what survives (an Admin\'s agent records access only; a Member\'s agent cannot)', async () => {
    const adminAgent = await connect(tokens.admin);
    const memberAgent = await connect(tokens.member);
    const scoped = (await createApiKey(t.db, workspaceId, 'Register only', {scopes: [API_KEY_SCOPE.appsRead, API_KEY_SCOPE.appsWrite]})).key;
    const access = (await callApi(tokens.admin, 'GET', `/api/apps/${portal}/access`)).body.access[0];
    const statuses = {
      memberAgentAdds: (await callApi(memberAgent, 'POST', `/api/apps/${portal}/access`, {body: {email: 'sam@example.test', name: 'Sam New'}})).status,
      adminAgentRemoves: (await callApi(adminAgent, 'POST', `/api/apps/${portal}/access/${access.id}/remove`, {body: {reason: 'Leaving'}})).status,
      adminAgentHandsOver: (await callApi(adminAgent, 'POST', `/api/people/${lee}/hand-over`, {body: {toPersonId: avery}})).status,
      adminAgentDryRun: (await callApi(adminAgent, 'POST', '/api/access/import/dry-run', {body: 'app_name,person_email\n', headers: {'content-type': 'text/csv'}})).status,
      scopedAdds: (await callApi(scoped, 'POST', `/api/apps/${portal}/access`, {body: {personId: avery}})).status,
      scopedLeavers: (await callApi(scoped, 'GET', '/api/leavers')).status,
      scopedFootprint: (await callApi(scoped, 'GET', `/api/people/${lee}/footprint`)).status,
      adminAgentAdds: (await callApi(adminAgent, 'POST', `/api/apps/${portal}/access`, {body: {email: 'sam@example.test', name: 'Sam New', note: 'Contributor in Azure'}})).status,
    };
    expect(statuses).toEqual({
      memberAgentAdds: 403,
      adminAgentRemoves: 403,
      adminAgentHandsOver: 403,
      adminAgentDryRun: 403,
      scopedAdds: 403,
      scopedLeavers: 403,
      scopedFootprint: 403,
      adminAgentAdds: 201,
    });
  }, 60_000);
});
