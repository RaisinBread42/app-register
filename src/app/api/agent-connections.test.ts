import {eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, MEMBER_ROLE, RELATIONSHIP_TARGET, RELATIONSHIP_VERIFICATION} from '@/lib/constants';
import {callApi as callApiOnce, type RequestOptions} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {appContracts, appRelationships, auditEvents, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin} from '@/lib/services/users';
import {GUIDE_EXAMPLE} from '@/lib/agent-guide';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** Every POST carries a fresh Idempotency-Key, as the guide tells an agent to. */
const callApi = (token: string, method: string, url: string, options: RequestOptions = {}) =>
  callApiOnce(token, method, url, {...options, idempotencyKey: options.idempotencyKey ?? (method === 'POST' ? newId() : undefined)});
const signedOut = (method: string, url: string, body?: unknown) => callApi('', method, url, {body, key: null});

/** [59] An AI agent's connection through the routes (PGlite), answers checked against the OpenAPI spec. Fictional data only. */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';

describe('[59] AI agent connections API', () => {
  let workspaceId: string;
  let rileyId: string;
  let tokens: {admin: string; member: string; otherAdmin: string};

  beforeEach(async () => {
    t = await createTestDb();
    workspaceId = (await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP)).workspaceId;
    rileyId = await addUser(t.db, workspaceId, {name: 'Riley Member', email: 'riley@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    const other = newId();
    await t.db.insert(workspaces).values({id: other, name: 'Fabrikam', slug: 'fabrikam'});
    await addUser(t.db, other, {name: 'Quinn Admin', email: 'quinn@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    const token = async (email: string) => (await signIn(t.db, {email, password: PASSWORD})).token;
    tokens = {admin: await token('morgan@example.test'), member: await token('riley@example.test'), otherAdmin: await token('quinn@example.test')};
  });

  /** The flow the guide describes: ask, the person approves, pick up once. */
  async function connect(approver: string, agentName = 'Claude'): Promise<string> {
    const started = await signedOut('POST', '/api/agent-connections', {agentName});
    expect(started.status).toBe(201);
    const {userCode, pollToken, approveUrl} = started.body.request;
    expect(approveUrl).toContain(`/connect?code=${userCode}`);
    expect((await signedOut('POST', '/api/agent-connections/token', {pollToken})).body).toEqual({status: 'pending'});
    expect((await callApi(approver, 'GET', `/api/agent-connections/requests/${userCode}`)).body.request).toMatchObject({agentName, status: 'pending'});
    expect((await callApi(approver, 'POST', `/api/agent-connections/requests/${userCode}/decision`, {body: {decision: 'approve'}})).status).toBe(200);
    const picked = await signedOut('POST', '/api/agent-connections/token', {pollToken});
    expect(picked.body.status).toBe('approved');
    return picked.body.token as string;
  }

  it('AC3: an agent acts as the user who approved it, recorded as "<user> via <agent>", and is refused deletes, Admin-only routes, the password and answering agent requests, even when an Admin approved it', async () => {
    const agent = await connect(tokens.member);
    // The guide has the agent check whose session it got before it saves anything.
    expect((await callApi(agent, 'GET', '/api/sessions/current')).body).toMatchObject({user: {name: 'Riley Member'}, workspace: {id: workspaceId}});
    const before = new Set((await t.db.select({id: auditEvents.id}).from(auditEvents)).map((row) => row.id));
    const person = async (name: string, email: string) => (await callApi(agent, 'POST', '/api/people', {body: {name, email}})).body.person;
    const avery = await person('Avery Owner', 'avery@example.test');
    const blake = await person('Blake Owner', 'blake@example.test');
    const app = (await callApi(agent, 'POST', '/api/apps', {body: {name: 'Customer Portal', kind: APP_KIND.inHouse, ownerId: avery.id}})).body.app;
    expect((await callApi(agent, 'PATCH', `/api/apps/${app.id}`, {body: {ownerId: blake.id}})).status).toBe(200);
    expect((await callApi(agent, 'POST', `/api/apps/${app.id}/contract`, {body: {renewalDate: '2027-06-30', isAutoRenew: true, noticePeriodDays: 30}})).status).toBe(200);
    expect((await callApi(agent, 'POST', `/api/apps/${app.id}/relationships`, {body: {targetKind: RELATIONSHIP_TARGET.api, targetName: 'Payments API', verification: RELATIONSHIP_VERIFICATION.person}})).status).toBe(201);

    const via = 'Riley Member via Claude';
    const events = (await t.db.select().from(auditEvents).where(eq(auditEvents.workspaceId, workspaceId))).filter((row) => !before.has(row.id));
    expect(events.length).toBeGreaterThan(0);
    expect(events.map((row) => row.actor)).toEqual(events.map(() => via));
    expect(events.map((row) => row.actorUserId)).toEqual(events.map(() => rileyId));
    expect(await t.db.select({by: appContracts.createdBy, userId: appContracts.createdByUserId}).from(appContracts).where(eq(appContracts.appId, app.id))).toEqual([{by: via, userId: rileyId}]);
    expect((await t.db.select({by: appRelationships.verifiedBy}).from(appRelationships).where(eq(appRelationships.appId, app.id)))[0].by).toBe(via);

    const adminAgent = await connect(tokens.admin, 'Copilot');
    const dependency = (await callApi(tokens.admin, 'POST', `/api/apps/${app.id}/dependencies`, {body: {name: 'left-pad', currentVersion: '1.0.0'}})).body.dependency;
    const another = (await signedOut('POST', '/api/agent-connections', {agentName: 'Other agent'})).body.request;
    const refused = {
      deleteDependency: (await callApi(adminAgent, 'DELETE', `/api/apps/${app.id}/dependencies/${dependency.id}`)).status,
      listUsers: (await callApi(adminAgent, 'GET', '/api/users')).status,
      createApiKey: (await callApi(adminAgent, 'POST', '/api/api-keys', {body: {name: 'Agent key'}})).status,
      exportWorkspace: (await callApi(adminAgent, 'GET', '/api/workspace/export')).status,
      changePassword: (await callApi(adminAgent, 'POST', '/api/sessions/current/password', {body: {currentPassword: PASSWORD, newPassword: 'another long password'}})).status,
      approveAnotherAgent: (await callApi(adminAgent, 'POST', `/api/agent-connections/requests/${another.userCode}/decision`, {body: {decision: 'approve'}})).status,
      listAgents: (await callApi(adminAgent, 'GET', '/api/agent-connections')).status,
      signOut: (await callApi(adminAgent, 'DELETE', '/api/sessions/current')).status,
    };
    expect(refused).toEqual({deleteDependency: 403, listUsers: 403, createApiKey: 403, exportWorkspace: 403, changePassword: 403, approveAnotherAgent: 403, listAgents: 403, signOut: 403});
    // What a Member may do, it still may: read and change the register.
    expect((await callApi(adminAgent, 'PATCH', `/api/apps/${app.id}`, {body: {description: 'Self-service portal'}})).status).toBe(200);
  });

  it('AC4: a user lists and revokes their agent; the agent stops working at once; a Member cannot revoke an Admin\'s agent, an Admin can revoke a Member\'s', async () => {
    const memberAgent = await connect(tokens.member);
    const adminAgent = await connect(tokens.admin, 'Copilot');
    const mine = (await callApi(tokens.member, 'GET', '/api/agent-connections')).body.sessions;
    expect(mine.map((row: {agentName: string}) => row.agentName)).toEqual(['Claude']);
    const all = (await callApi(tokens.admin, 'GET', '/api/agent-connections')).body.sessions;
    const adminSession = all.find((row: {agentName: string}) => row.agentName === 'Copilot');
    expect((await callApi(tokens.member, 'DELETE', `/api/agent-connections/${adminSession.id}`)).status).toBe(403);
    expect((await callApi(tokens.admin, 'DELETE', `/api/agent-connections/${mine[0].id}`)).status).toBe(204);
    expect((await callApi(memberAgent, 'GET', '/api/apps')).status).toBe(401);
    expect((await callApi(adminAgent, 'GET', '/api/apps')).status).toBe(200);
  });

  it('the guide\'s worked example, sent as written by an agent, adds exactly one application with its hosting, dependencies and relationships, and no other application', async () => {
    const agent = await connect(tokens.member);
    const before = (await callApi(agent, 'GET', '/api/apps')).body.apps.length;
    const owner = (await callApi(agent, 'POST', '/api/people', {body: GUIDE_EXAMPLE.owner})).body.person;
    const created = await callApi(agent, 'POST', '/api/apps', {body: {...GUIDE_EXAMPLE.app, ownerId: owner.id}});
    expect(created.status).toBe(201);
    const appId = created.body.app.id;
    expect((await callApi(agent, 'POST', `/api/apps/${appId}/dependencies/import`, {body: GUIDE_EXAMPLE.packageFile})).status).toBe(200);
    for (const entry of GUIDE_EXAMPLE.hosting) {
      expect((await callApi(agent, 'POST', `/api/apps/${appId}/hosting`, {body: entry})).status).toBe(201);
    }
    for (const relationship of GUIDE_EXAMPLE.relationships) {
      expect((await callApi(agent, 'POST', `/api/apps/${appId}/relationships`, {body: {...relationship, verification: RELATIONSHIP_VERIFICATION.person}})).status).toBe(201);
    }

    // What the guide's "check what you saved" step reads back.
    const apps = (await callApi(agent, 'GET', '/api/apps')).body.apps as {name: string}[];
    expect(apps.length).toBe(before + 1);
    expect(apps.filter((app) => (GUIDE_EXAMPLE.notApplications as readonly string[]).includes(app.name))).toEqual([]);
    expect((await callApi(agent, 'GET', `/api/apps/${appId}`)).body.app).toMatchObject({name: GUIDE_EXAMPLE.app.name, repositoryUrl: GUIDE_EXAMPLE.app.repositoryUrl});
    expect((await callApi(agent, 'GET', `/api/apps/${appId}/hosting`)).body.hosting).toHaveLength(GUIDE_EXAMPLE.hosting.length);
    expect((await callApi(agent, 'GET', `/api/apps/${appId}/dependencies`)).body.dependencies).toHaveLength(Object.keys(GUIDE_EXAMPLE.packageFile.dependencies).length);
    const dependsOn = (await callApi(agent, 'GET', `/api/apps/${appId}/relationships`)).body.relationships.dependsOn as {targetName: string}[];
    expect(dependsOn.map((relationship) => relationship.targetName).sort()).toEqual(GUIDE_EXAMPLE.relationships.map((relationship) => relationship.targetName).sort());
  });

  it('an agent approved in one workspace sees nothing of another, and a signed-out caller can neither look at nor answer a request', async () => {
    const bOwner = (await callApi(tokens.otherAdmin, 'POST', '/api/people', {body: {name: 'Bo Owner', email: 'bo@example.test'}})).body.person;
    const bApp = (await callApi(tokens.otherAdmin, 'POST', '/api/apps', {body: {name: 'Fabrikam Shop', kind: APP_KIND.saas, ownerId: bOwner.id}})).body.app;
    const agent = await connect(tokens.admin);
    expect((await callApi(agent, 'GET', `/api/apps/${bApp.id}`)).status).toBe(404);
    expect(JSON.stringify((await callApi(agent, 'GET', '/api/apps')).body)).not.toContain('Fabrikam Shop');
    const request = (await signedOut('POST', '/api/agent-connections', {})).body.request;
    expect((await signedOut('GET', `/api/agent-connections/requests/${request.userCode}`)).status).toBe(401);
    expect((await signedOut('POST', `/api/agent-connections/requests/${request.userCode}/decision`, {decision: 'approve'})).status).toBe(401);
  });
});
