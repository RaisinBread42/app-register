import {eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, MEMBER_ROLE, PERSON_STATUS} from '@/lib/constants';
import {callApi as callApiOnce, type RequestOptions} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {appDependencies, apps, auditEvents} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin} from '@/lib/services/users';
import * as agentConnection from '@/app/api/agent-connections/[id]/route';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** [59] Adversarial: where an AI agent's session can do more than the change promises. Fictional data only. */

const callApi = (token: string, method: string, url: string, options: RequestOptions = {}) =>
  callApiOnce(token, method, url, {...options, idempotencyKey: options.idempotencyKey ?? (method === 'POST' || method === 'PATCH' ? newId() : undefined)});
const signedOut = (method: string, url: string, body?: unknown) => callApi('', method, url, {body, key: null});

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';

describe('[59] adversarial: AI agent sessions', () => {
  let tokens: {admin: string; member: string};

  beforeEach(async () => {
    t = await createTestDb();
    const workspaceId = (await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP)).workspaceId;
    await addUser(t.db, workspaceId, {name: 'Riley Member', email: 'riley@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    const token = async (email: string) => (await signIn(t.db, {email, password: PASSWORD})).token;
    tokens = {admin: await token('morgan@example.test'), member: await token('riley@example.test')};
  });

  async function connect(approver: string, agentName = 'Claude'): Promise<string> {
    const {userCode, pollToken} = (await signedOut('POST', '/api/agent-connections', {agentName})).body.request;
    expect((await callApi(approver, 'POST', `/api/agent-connections/requests/${userCode}/decision`, {body: {decision: 'approve'}})).status).toBe(200);
    return (await signedOut('POST', '/api/agent-connections/token', {pollToken})).body.token as string;
  }

  async function appWithOwner(token: string) {
    const owner = (await callApi(token, 'POST', '/api/people', {body: {name: 'Avery Owner', email: 'avery@example.test'}})).body.person;
    const app = (await callApi(token, 'POST', '/api/apps', {body: {name: 'Customer Portal', kind: APP_KIND.inHouse, ownerId: owner.id}})).body.app;
    return {owner, app};
  }

  it('ADV59-1: an Admin\'s agent is refused the Admin-only list of people who have left (names and emails), as a Member is', async () => {
    const {owner} = await appWithOwner(tokens.admin);
    const leaver = (await callApi(tokens.admin, 'POST', '/api/people', {body: {name: 'Blake Leaver', email: 'blake@example.test'}})).body.person;
    expect((await callApi(tokens.admin, 'PATCH', `/api/people/${leaver.id}`, {body: {status: PERSON_STATUS.left, leftOn: '2026-11-01'}})).status).toBe(200);
    expect(owner.id).toBeTruthy();
    // A Member is refused: only an Admin lists leavers, to remove their personal data.
    expect((await callApi(tokens.member, 'GET', '/api/people?status=left')).status).toBe(403);

    const adminAgent = await connect(tokens.admin);
    const asAgent = await callApi(adminAgent, 'GET', '/api/people?status=left');
    // AC3 / D23 / docs/api.md: an agent has at most a Member's rights and is refused every Admin-only action.
    expect({status: asAgent.status, leaked: JSON.stringify(asAgent.body).includes('blake@example.test')}).toEqual({status: 403, leaked: false});
  });

  it('ADV59-2: an agent cannot archive an application (the route\'s own contract calls archiving a soft delete; agents are refused deletes)', async () => {
    const {app} = await appWithOwner(tokens.member);
    const agent = await connect(tokens.member);
    const archived = await callApi(agent, 'POST', `/api/apps/${app.id}/archive`);
    const [row] = await t.db.select({archivedAt: apps.archivedAt}).from(apps).where(eq(apps.id, app.id));
    expect({status: archived.status, isArchived: row.archivedAt !== null}).toEqual({status: 403, isArchived: false});
  });

  it('ADV59-3 (fixed): an agent cannot delete an application\'s dependencies by importing an empty package file: its import is add-only', async () => {
    const {app} = await appWithOwner(tokens.member);
    const lockfile = JSON.stringify({name: 'portal', dependencies: {'left-pad': '1.3.0', express: '4.21.2'}});
    expect((await callApi(tokens.member, 'POST', `/api/apps/${app.id}/dependencies/import`, {body: lockfile})).status).toBe(200);
    expect(await t.db.select().from(appDependencies).where(eq(appDependencies.appId, app.id))).toHaveLength(2);

    const agent = await connect(tokens.member);
    const emptied = await callApi(agent, 'POST', `/api/apps/${app.id}/dependencies/import`, {body: JSON.stringify({name: 'portal', dependencies: {}})});
    const left = await t.db.select().from(appDependencies).where(eq(appDependencies.appId, app.id));
    expect({status: emptied.status, removed: emptied.body?.import?.removed ?? 0, remaining: left.length}).toEqual({status: 200, removed: 0, remaining: 2});
  });

  it('ADV59-4: disconnecting with a malformed id answers 404, as every other malformed id in the API does', async () => {
    // Called without the spec check, so a 500 shows as a 500 rather than a spec mismatch.
    const response = await agentConnection.DELETE(
      new Request('http://localhost/api/agent-connections/not-a-uuid', {method: 'DELETE', headers: {authorization: `Bearer ${tokens.admin}`}}),
      {params: Promise.resolve({id: 'not-a-uuid'})},
    );
    expect(response.status).toBe(404);
  });

  it('ADV59-5: approving again after the agent picked up its session changes nothing (docs/api.md: answering the same way again changes nothing)', async () => {
    const {userCode, pollToken} = (await signedOut('POST', '/api/agent-connections', {agentName: 'Claude'})).body.request;
    const path = `/api/agent-connections/requests/${userCode}/decision`;
    expect((await callApi(tokens.member, 'POST', path, {body: {decision: 'approve'}})).status).toBe(200);
    expect((await signedOut('POST', '/api/agent-connections/token', {pollToken})).body.status).toBe('approved');
    // The user's second click (or a retry of a slow first one) lands after the agent's 5-second poll collected the session.
    const again = await callApi(tokens.member, 'POST', path, {body: {decision: 'approve'}});
    expect({status: again.status, error: again.body?.error}).toEqual({status: 200, error: undefined});
  });

  it('ADV59-12: asking to connect with no body works, as the OpenAPI spec says (requestBody required: false, agentName optional)', async () => {
    const started = await callApi('', 'POST', '/api/agent-connections', {key: null});
    expect({status: started.status, error: started.body?.error}).toEqual({status: 201, error: undefined});
  });

  it('ADV59-14: every change an agent saves appears in the audit trail as "<user> via <agent>" (AC3), including the ones the guide tells it to make', async () => {
    const agent = await connect(tokens.member);
    const via = async () => (await t.db.select({id: auditEvents.id}).from(auditEvents).where(eq(auditEvents.actor, 'Riley Member via Claude'))).length;
    const recorded: Record<string, boolean> = {};
    const step = async (name: string, call: () => Promise<{status: number; body: any}>) => { // eslint-disable-line @typescript-eslint/no-explicit-any
      const before = await via();
      const response = await call();
      expect(response.status, name).toBeLessThan(300);
      recorded[name] = (await via()) > before;
      return response.body;
    };
    const owner = (await step('add an owner', () => callApi(agent, 'POST', '/api/people', {body: {name: 'Avery Owner', email: 'avery@example.test'}}))).person;
    const app = (await step('add an application', () => callApi(agent, 'POST', '/api/apps', {body: {name: 'Customer Portal', kind: APP_KIND.inHouse, ownerId: owner.id}}))).app;
    await step('change its description', () => callApi(agent, 'PATCH', `/api/apps/${app.id}`, {body: {description: 'Self-service portal'}}));
    await step('add a dependency', () => callApi(agent, 'POST', `/api/apps/${app.id}/dependencies`, {body: {name: 'left-pad', currentVersion: '1.3.0'}}));
    await step('add hosting', () => callApi(agent, 'POST', `/api/apps/${app.id}/hosting`, {body: {provider: 'Azure', service: 'App Service'}}));
    await step('mark the owner as left', () => callApi(agent, 'PATCH', `/api/people/${owner.id}`, {body: {status: PERSON_STATUS.left, leftOn: '2026-11-01'}}));
    expect(recorded).toEqual({'add an owner': true, 'add an application': true, 'change its description': true, 'add a dependency': true, 'add hosting': true, 'mark the owner as left': true});
  });

  it('ADV59-13 (decided, D23): an agent may download the applications CSV, as its user may; the export AC3 refuses is the Admin-only workspace export', async () => {
    await appWithOwner(tokens.member);
    const agent = await connect(tokens.member);
    const exported = await callApi(agent, 'GET', '/api/apps/export');
    expect(exported.status).toBe(200);
    expect(String(exported.body)).toContain('avery@example.test');
  });
});
