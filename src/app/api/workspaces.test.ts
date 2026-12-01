import {and, eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, AUDIT_ACTION, MEMBER_ROLE} from '@/lib/constants';
import {callApi as callApiOnce, type RequestOptions} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {auditEvents, users, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {hashPassword} from '@/lib/services/passwords';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin} from '@/lib/services/users';
import {acceptPendingInvitations} from '@/lib/services/workspaces';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** Every POST and PATCH carries a fresh Idempotency-Key, as the UI sends one. */
const callApi = (token: string, method: string, url: string, options: RequestOptions = {}) =>
  callApiOnce(token, method, url, {...options, idempotencyKey: options.idempotencyKey ?? newId()});
const signedOut = (method: string, url: string, body?: unknown) => callApi('', method, url, {body, key: null});

/** [81] Workspaces through the routes (PGlite), answers checked against the OpenAPI spec. Fictional names and example.test addresses only. */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';

describe('[81] workspaces API', () => {
  let contosoId: string;
  let tokens: {morgan: string; riley: string; quinn: string};

  beforeEach(async () => {
    t = await createTestDb();
    contosoId = (await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP)).workspaceId;
    await t.db.update(workspaces).set({name: 'Contoso'}).where(eq(workspaces.id, contosoId));
    await addUser(t.db, contosoId, {name: 'Riley Member', email: 'riley@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    const fabrikam = newId();
    await t.db.insert(workspaces).values({id: fabrikam, name: 'Fabrikam', slug: 'fabrikam'});
    await addUser(t.db, fabrikam, {name: 'Quinn Admin', email: 'quinn@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    tokens = {morgan: await token('morgan@example.test'), riley: await token('riley@example.test'), quinn: await token('quinn@example.test')};
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const token = async (email: string) => (await signIn(t.db, {email, password: PASSWORD})).token;

  /** The flow the agent guide describes, approved into the workspace the person chose. */
  async function connectAgent(approver: string, workspaceId?: string): Promise<string> {
    const {userCode, pollToken} = (await signedOut('POST', '/api/agent-connections', {agentName: 'Claude'})).body.request;
    const decided = await callApi(approver, 'POST', `/api/agent-connections/requests/${userCode}/decision`, {body: {decision: 'approve', workspaceId}});
    expect(decided.status).toBe(200);
    return (await signedOut('POST', '/api/agent-connections/token', {pollToken})).body.token as string;
  }

  async function createWorkspace(person: string, name: string): Promise<string> {
    const created = await callApi(person, 'POST', '/api/workspaces', {body: {name}});
    expect(created.status).toBe(201);
    return created.body.workspace.id as string;
  }

  it('AC1: a signed-in person creates a workspace by name, becomes its Admin and lands in it; it starts empty, with the first-run checklist', async () => {
    const northwindId = await createWorkspace(tokens.riley, 'Northwind');
    expect((await callApi(tokens.riley, 'GET', '/api/workspaces')).body.workspaces).toEqual([
      {id: contosoId, name: 'Contoso', role: MEMBER_ROLE.member},
      {id: northwindId, name: 'Northwind', role: MEMBER_ROLE.admin},
    ]);
    expect((await callApi(tokens.riley, 'POST', `/api/workspaces/${northwindId}/switch`)).body.workspace).toEqual({id: northwindId, name: 'Northwind'});
    expect((await callApi(tokens.riley, 'GET', '/api/apps')).body.apps).toEqual([]);
    expect((await callApi(tokens.riley, 'GET', '/api/people')).body.people).toEqual([]);
    expect((await callApi(tokens.riley, 'GET', '/api/onboarding')).body.onboarding).toMatchObject({isDismissed: false, demoLoadedAt: null});
    // Admin there: the Admin-only routes answer.
    expect((await callApi(tokens.riley, 'GET', '/api/users')).body.users).toEqual([expect.objectContaining({name: 'Riley Member', role: MEMBER_ROLE.admin})]);
    // A new session starts in the workspace used last.
    expect((await signIn(t.db, {email: 'riley@example.test', password: PASSWORD})).workspace).toEqual({id: northwindId, name: 'Northwind'});
    const [event] = await t.db.select().from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.workspaceCreated));
    expect(event).toMatchObject({workspaceId: northwindId, actor: 'Riley Member', toValue: 'Northwind'});
    // Two workspaces of the same name get different slugs.
    expect((await callApi(tokens.morgan, 'POST', '/api/workspaces', {body: {name: 'Northwind'}})).status).toBe(201);
    expect((await callApi(tokens.morgan, 'POST', '/api/workspaces', {body: {name: '  '}})).status).toBe(400);
  });

  it('AC2: the session names its workspace; switching lists only my workspaces and moves the session; nobody switches into a workspace they do not belong to', async () => {
    expect((await callApi(tokens.morgan, 'GET', '/api/workspace')).body.workspace).toEqual({id: contosoId, name: 'Contoso'});
    const northwindId = await createWorkspace(tokens.morgan, 'Northwind');
    const fabrikamId = (await callApi(tokens.quinn, 'GET', '/api/workspace')).body.workspace.id as string;
    expect((await callApi(tokens.morgan, 'GET', '/api/workspaces')).body.workspaces.map((row: {name: string}) => row.name)).toEqual(['Contoso', 'Northwind']);
    expect((await callApi(tokens.morgan, 'POST', `/api/workspaces/${northwindId}/switch`)).status).toBe(200);
    expect((await callApi(tokens.morgan, 'GET', '/api/workspace')).body.workspace.name).toBe('Northwind');
    // Someone else's workspace, a made-up id and a malformed one: 404, and the session stays where it was.
    for (const id of [fabrikamId, newId(), 'not-a-uuid']) {
      expect((await callApi(tokens.morgan, 'POST', `/api/workspaces/${id}/switch`)).status).toBe(404);
    }
    expect((await callApi(tokens.morgan, 'GET', '/api/workspace')).body.workspace.name).toBe('Northwind');
    expect((await callApi(tokens.morgan, 'POST', `/api/workspaces/${contosoId}/switch`)).body.workspace.name).toBe('Contoso');
  });

  it('AC3: an Admin renames the workspace and invites by email; the invitation becomes a membership when that email, verified by Cognito, signs in', async () => {
    vi.stubEnv('AUTH_PROVIDER', 'cognito');
    const renamed = await callApi(tokens.morgan, 'PATCH', '/api/workspace', {body: {name: 'Contoso Ltd'}});
    expect(renamed.body.workspace).toEqual({id: contosoId, name: 'Contoso Ltd'});
    // Quinn has an account (in Fabrikam), Sam has none: both get an invitation, and the answers look alike.
    const quinnInvited = await callApi(tokens.morgan, 'POST', '/api/workspace/invitations', {body: {email: 'Quinn@Example.test', role: MEMBER_ROLE.admin}});
    const samInvited = await callApi(tokens.morgan, 'POST', '/api/workspace/invitations', {body: {email: 'sam@example.test', role: MEMBER_ROLE.member}});
    expect([quinnInvited.status, samInvited.status]).toEqual([201, 201]);
    expect(Object.keys(quinnInvited.body.invitation)).toEqual(Object.keys(samInvited.body.invitation));
    expect(JSON.stringify(quinnInvited.body)).not.toContain('Quinn Admin');
    expect(samInvited.body.invitation).toMatchObject({email: 'sam@example.test', role: MEMBER_ROLE.member, invitedBy: 'Morgan Admin', acceptedAt: null, revokedAt: null});
    expect((await callApi(tokens.morgan, 'GET', '/api/workspace/invitations')).body.invitations).toHaveLength(2);
    expect((await callApi(tokens.morgan, 'POST', '/api/workspace/invitations', {body: {email: 'sam@example.test', role: MEMBER_ROLE.admin}})).status).toBe(400);
    // Quinn's password account is not proof of the email: nothing yet.
    expect((await callApi(tokens.quinn, 'GET', '/api/workspaces')).body.workspaces.map((row: {name: string}) => row.name)).toEqual(['Fabrikam']);
    // Sam signs up through Cognito, which verified the email ([82] links the account, then accepts): Sam is a member.
    const samId = newId();
    await t.db.insert(users).values({id: samId, name: 'Sam Newcomer', email: 'sam@example.test', passwordHash: await hashPassword(PASSWORD), emailVerifiedAt: new Date()});
    expect(await acceptPendingInvitations(t.db, samId, 'sam@example.test')).toEqual([contosoId]);
    const sam = await signIn(t.db, {email: 'sam@example.test', password: PASSWORD});
    expect(sam.workspace).toEqual({id: contosoId, name: 'Contoso Ltd'});
    expect(sam.user.role).toBe(MEMBER_ROLE.member);
    expect((await callApi(tokens.morgan, 'GET', '/api/workspace/invitations')).body.invitations.map((row: {email: string}) => row.email)).toEqual(['quinn@example.test']);
    const actions = (await t.db.select({action: auditEvents.action}).from(auditEvents).where(eq(auditEvents.workspaceId, contosoId))).map((row) => row.action);
    expect(actions).toEqual(expect.arrayContaining([AUDIT_ACTION.workspaceRenamed, AUDIT_ACTION.invitationCreated, AUDIT_ACTION.invitationAccepted]));
    // With password sign-in, inviting is refused.
    vi.stubEnv('AUTH_PROVIDER', 'local');
    expect((await callApi(tokens.morgan, 'POST', '/api/workspace/invitations', {body: {email: 'kai@example.test', role: MEMBER_ROLE.member}})).body.error).toMatch(/Invitations need Cognito sign-in/);
  });

  it('AC4: the approval binds an agent to one workspace the person chose; the API tells it the name; it can never switch or create a workspace', async () => {
    const northwindId = await createWorkspace(tokens.morgan, 'Northwind');
    const agent = await connectAgent(tokens.morgan, northwindId);
    expect((await callApi(agent, 'GET', '/api/workspace')).body.workspace).toEqual({id: northwindId, name: 'Northwind'});
    const owner = (await callApi(agent, 'POST', '/api/people', {body: {name: 'Avery Owner', email: 'avery@example.test'}})).body.person;
    expect((await callApi(agent, 'POST', '/api/apps', {body: {name: 'Harbour Bookings', kind: APP_KIND.inHouse, ownerId: owner.id}})).status).toBe(201);
    // Morgan's own session is still in Contoso, which the agent never touched.
    expect((await callApi(tokens.morgan, 'GET', '/api/apps')).body.apps).toEqual([]);
    // The agent is bound: no switching, no new workspace, no list of the person's other workspaces.
    expect((await callApi(agent, 'POST', `/api/workspaces/${contosoId}/switch`)).status).toBe(403);
    expect((await callApi(agent, 'POST', '/api/workspaces', {body: {name: 'Agent made'}})).status).toBe(403);
    expect((await callApi(agent, 'GET', '/api/workspaces')).status).toBe(403);
    // An API key cannot either.
    const key = (await createApiKey(t.db, contosoId, 'Scripts')).key;
    expect((await callApi(key, 'POST', '/api/workspaces', {body: {name: 'Key made'}})).status).toBe(403);
    expect((await callApi(key, 'POST', `/api/workspaces/${contosoId}/switch`)).status).toBe(403);
    expect((await callApi(key, 'GET', '/api/workspace')).body.workspace.name).toBe('Contoso');
    // Approving into a workspace the person is not a member of is refused.
    const fabrikamId = (await callApi(tokens.quinn, 'GET', '/api/workspace')).body.workspace.id as string;
    const {userCode} = (await signedOut('POST', '/api/agent-connections', {agentName: 'Claude'})).body.request;
    expect((await callApi(tokens.morgan, 'POST', `/api/agent-connections/requests/${userCode}/decision`, {body: {decision: 'approve', workspaceId: fabrikamId}})).status).toBe(404);
    const approved = await t.db
      .select()
      .from(auditEvents)
      .where(and(eq(auditEvents.action, AUDIT_ACTION.agentApproved), eq(auditEvents.workspaceId, northwindId)));
    expect(approved).toHaveLength(1);
  });

  it('AC5: a person in two workspaces never sees one in the other, through the API, the export and an agent', async () => {
    const keyContoso = (await createApiKey(t.db, contosoId, 'Contoso scripts')).key;
    const owner = (await callApi(keyContoso, 'POST', '/api/people', {body: {name: 'Avery Owner', email: 'avery@example.test'}})).body.person;
    await callApi(keyContoso, 'POST', '/api/apps', {body: {name: 'Contoso CRM', kind: APP_KIND.saas, ownerId: owner.id}});
    const northwindId = await createWorkspace(tokens.morgan, 'Northwind');
    await callApi(tokens.morgan, 'POST', `/api/workspaces/${northwindId}/switch`);
    const agent = await connectAgent(tokens.morgan);
    const seen: string[] = [];
    for (const caller of [tokens.morgan, agent]) {
      for (const url of ['/api/apps', '/api/people', '/api/notices', '/api/audit-events', '/api/apps/export', '/api/governance/history']) {
        seen.push(JSON.stringify((await callApi(caller, 'GET', url)).body));
      }
    }
    const exported = (await callApi(tokens.morgan, 'GET', '/api/workspace/export')).body as Buffer;
    seen.push(exported.toString('latin1'));
    expect(seen.filter((text) => text.includes('Contoso CRM') || text.includes('avery@example.test') || text.includes(owner.id))).toEqual([]);
  });
});
