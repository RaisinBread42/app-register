import {and, eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, AUDIT_ACTION, MEMBER_ROLE} from '@/lib/constants';
import {callApi as callApiOnce, type RequestOptions} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {auditEvents, workspaceInvitations, workspaces} from '@/lib/db/schema';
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

const callApi = (token: string, method: string, url: string, options: RequestOptions = {}) =>
  callApiOnce(token, method, url, {...options, idempotencyKey: options.idempotencyKey ?? newId()});
const signedOut = (method: string, url: string, body?: unknown) => callApi('', method, url, {body, key: null});

/** [81] Adversarial review of PR #151. Fictional names and example.test addresses only. */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const ATTACKER_PASSWORD = 'chosen by someone else entirely';

describe('[81] workspaces: adversarial', () => {
  let contosoId: string;
  let tokens: {morgan: string; riley: string; quinn: string};

  beforeEach(async () => {
    t = await createTestDb();
    // Adapted (lead decision 2): invitations exist only with Cognito sign-in; with password sign-in inviting is a 400.
    vi.stubEnv('AUTH_PROVIDER', 'cognito');
    contosoId = (await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP)).workspaceId;
    await t.db.update(workspaces).set({name: 'Contoso'}).where(eq(workspaces.id, contosoId));
    await addUser(t.db, contosoId, {name: 'Riley Member', email: 'riley@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    const fabrikam = newId();
    await t.db.insert(workspaces).values({id: fabrikam, name: 'Fabrikam', slug: 'fabrikam'});
    await addUser(t.db, fabrikam, {name: 'Quinn Admin', email: 'quinn@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    tokens = {morgan: await token('morgan@example.test'), riley: await token('riley@example.test'), quinn: await token('quinn@example.test')};
    // Contoso holds client data.
    const key = (await createApiKey(t.db, contosoId, 'Contoso scripts')).key;
    const owner = (await callApi(key, 'POST', '/api/people', {body: {name: 'Avery Owner', email: 'avery@example.test'}})).body.person;
    await callApi(key, 'POST', '/api/apps', {body: {name: 'Contoso CRM', kind: APP_KIND.saas, ownerId: owner.id}});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const token = async (email: string, password = PASSWORD) => (await signIn(t.db, {email, password})).token;

  /**
   * Adapted ([82] AC5): with Cognito sign-in, adding a user with a starting password is off (404), which closes these
   * attacks at the root. The account is then made as it could have been before the switch, with local sign-in, so the
   * invariants below are still checked.
   */
  const addWithPassword = async (adminToken: string, workspaceId: string, user: {name: string; email: string; password: string}) => {
    expect((await callApi(adminToken, 'POST', '/api/users', {body: {...user, role: MEMBER_ROLE.member}})).status).toBe(404);
    await addUser(t.db, workspaceId, {...user, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
  };
  const fabrikamId = async () => (await t.db.select({id: workspaces.id}).from(workspaces).where(eq(workspaces.slug, 'fabrikam')))[0].id;

  it('an Admin of ANOTHER workspace cannot claim an invitation to Contoso by creating an account for the invited email', async () => {
    // Contoso's Admin invites a new colleague who has no account yet, as an Admin.
    expect((await callApi(tokens.morgan, 'POST', '/api/workspace/invitations', {body: {email: 'sam@example.test', role: MEMBER_ROLE.admin}})).status).toBe(201);
    // Quinn, Admin of Fabrikam only, makes an account with that email and a password Quinn chose.
    await addWithPassword(tokens.quinn, await fabrikamId(), {name: 'Sam', email: 'sam@example.test', password: ATTACKER_PASSWORD});
    // Quinn signs in with it.
    const hijacked = await token('sam@example.test', ATTACKER_PASSWORD);
    const mine = (await callApi(hijacked, 'GET', '/api/workspaces')).body.workspaces.map((row: {name: string}) => row.name);
    expect(mine).not.toContain('Contoso');
    await callApi(hijacked, 'POST', `/api/workspaces/${contosoId}/switch`);
    expect(JSON.stringify((await callApi(hijacked, 'GET', '/api/apps')).body)).not.toContain('Contoso CRM');
  });

  it('an account pre-made for a predictable email by another workspace is not handed Contoso when Contoso adds that email', async () => {
    // Quinn (Fabrikam only) makes an account for an address Contoso is likely to add later, with Quinn's password.
    await addWithPassword(tokens.quinn, await fabrikamId(), {name: 'Sam Newcomer', email: 'sam@example.test', password: ATTACKER_PASSWORD});
    // Later, Contoso's Admin adds the new colleague by email, as an Admin.
    const added = await callApi(tokens.morgan, 'POST', '/api/workspace/invitations', {body: {email: 'sam@example.test', role: MEMBER_ROLE.admin}});
    expect(added.status).toBe(201);
    const hijacked = await token('sam@example.test', ATTACKER_PASSWORD);
    const roles = (await callApi(hijacked, 'GET', '/api/workspaces')).body.workspaces as {id: string; role: string}[];
    expect(roles.find((row) => row.id === contosoId)).toBeUndefined();
  });

  it('a Member of Contoso cannot become its Admin by creating a workspace and an account for an invited email', async () => {
    expect((await callApi(tokens.morgan, 'POST', '/api/workspace/invitations', {body: {email: 'sam@example.test', role: MEMBER_ROLE.admin}})).status).toBe(201);
    // Riley (a Member here) creates a workspace, so is an Admin there, and adds the invited email with Riley's own password.
    const sideId = (await callApi(tokens.riley, 'POST', '/api/workspaces', {body: {name: 'Riley side project'}})).body.workspace.id as string;
    await callApi(tokens.riley, 'POST', `/api/workspaces/${sideId}/switch`);
    await addWithPassword(tokens.riley, sideId, {name: 'Sam', email: 'sam@example.test', password: ATTACKER_PASSWORD});
    const hijacked = await signIn(t.db, {email: 'sam@example.test', password: ATTACKER_PASSWORD});
    const roles = (await callApi(hijacked.token, 'GET', '/api/workspaces')).body.workspaces as {id: string; role: string}[];
    expect(roles.find((row) => row.id === contosoId)).toBeUndefined();
  });

  it('the same Idempotency-Key repeated after landing in the new workspace creates nothing more (create runs at most once per key)', async () => {
    const key = newId();
    const first = await callApi(tokens.morgan, 'POST', '/api/workspaces', {body: {name: 'Northwind'}, idempotencyKey: key});
    expect(first.status).toBe(201);
    // createWorkspaceAction: create, then switch; the browser retries the same action (same key) after the switch landed.
    await callApi(tokens.morgan, 'POST', `/api/workspaces/${first.body.workspace.id}/switch`);
    const repeat = await callApi(tokens.morgan, 'POST', '/api/workspaces', {body: {name: 'Northwind'}, idempotencyKey: key});
    expect(repeat.body.workspace.id).toBe(first.body.workspace.id);
    expect((await callApi(tokens.morgan, 'GET', '/api/workspaces')).body.workspaces.filter((row: {name: string}) => row.name === 'Northwind')).toHaveLength(1);
  });

  it('an invitation consumed because the person was added another way leaves an audit event, and is not listed as pending meanwhile', async () => {
    await callApi(tokens.morgan, 'POST', '/api/workspace/invitations', {body: {email: 'sam@example.test', role: MEMBER_ROLE.member}});
    // The Admin then adds Sam with a starting password (Settings › Users).
    await addWithPassword(tokens.morgan, contosoId, {name: 'Sam', email: 'sam@example.test', password: PASSWORD});
    const pendingWhileMember = (await callApi(tokens.morgan, 'GET', '/api/workspace/invitations')).body.invitations;
    await signIn(t.db, {email: 'sam@example.test', password: PASSWORD});
    const [invitation] = await t.db.select().from(workspaceInvitations).where(eq(workspaceInvitations.workspaceId, contosoId));
    const accepted = await t.db
      .select()
      .from(auditEvents)
      .where(and(eq(auditEvents.workspaceId, contosoId), eq(auditEvents.action, AUDIT_ACTION.invitationAccepted)));
    expect({acceptedAt: invitation.acceptedAt !== null, auditEvents: accepted.length, pendingWhileMember: pendingWhileMember.length}).toEqual({
      acceptedAt: true,
      auditEvents: 1,
      pendingWhileMember: 0,
    });
  });

  // --- Hunted, expected to survive ---

  it('survives: removed from Contoso, a session parked elsewhere cannot switch back, and an agent approved into Contoso stops working', async () => {
    const sideId = (await callApi(tokens.riley, 'POST', '/api/workspaces', {body: {name: 'Side'}})).body.workspace.id as string;
    const {userCode, pollToken} = (await signedOut('POST', '/api/agent-connections', {agentName: 'Claude'})).body.request;
    expect((await callApi(tokens.riley, 'POST', `/api/agent-connections/requests/${userCode}/decision`, {body: {decision: 'approve', workspaceId: contosoId}})).status).toBe(200);
    const agent = (await signedOut('POST', '/api/agent-connections/token', {pollToken})).body.token as string;
    await callApi(tokens.riley, 'POST', `/api/workspaces/${sideId}/switch`);
    const rileyId = (await callApi(tokens.morgan, 'GET', '/api/users')).body.users.find((u: {name: string}) => u.name === 'Riley Member').id;
    expect((await callApi(tokens.morgan, 'DELETE', `/api/users/${rileyId}`)).status).toBeLessThan(300);
    expect((await callApi(tokens.riley, 'POST', `/api/workspaces/${contosoId}/switch`)).status).toBe(404);
    expect((await callApi(agent, 'GET', '/api/apps')).status).toBe(401);
  });

  it('survives: an Admin of another workspace cannot revoke or read Contoso invitations, and cannot approve an agent into Contoso', async () => {
    const invitation = (await callApi(tokens.morgan, 'POST', '/api/workspace/invitations', {body: {email: 'sam@example.test', role: MEMBER_ROLE.member}})).body.invitation;
    expect((await callApi(tokens.quinn, 'POST', `/api/workspace/invitations/${invitation.id}/revoke`)).status).toBe(404);
    expect((await callApi(tokens.quinn, 'GET', '/api/workspace/invitations')).body.invitations).toEqual([]);
    const {userCode} = (await signedOut('POST', '/api/agent-connections', {agentName: 'Claude'})).body.request;
    expect((await callApi(tokens.quinn, 'POST', `/api/agent-connections/requests/${userCode}/decision`, {body: {decision: 'approve', workspaceId: contosoId}})).status).toBe(404);
  });
});
