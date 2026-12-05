import {and, eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import * as mcpRoute from '@/app/api/mcp/route';
import {API_KEY_SCOPE, APP_KIND, AUDIT_ACTION, JSON_RPC_INVALID_REQUEST, MCP_ACCEPT, MCP_REQUEST_MAX_BYTES, MCP_TOOL, MEMBER_ROLE} from '@/lib/constants';
import {callApi as callApiOnce, type RequestOptions} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {appAccess, appDependencies, apps, auditEvents, deployReports, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {signIn} from '@/lib/services/sessions';
import {fakeRegistry} from '@/lib/services/test/fake-registry';
import {addUser, createFirstAdmin} from '@/lib/services/users';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/**
 * [89] Adversarial review of the MCP server: breaking cases. Raw requests go straight to the route handler so headers,
 * bodies and batches can be shaped the way a hostile or broken client would. Fictional data only.
 */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const MCP_URL = 'http://localhost/api/mcp';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

const callApi = (token: string, method: string, url: string, options: RequestOptions = {}) =>
  callApiOnce(token, method, url, {...options, idempotencyKey: options.idempotencyKey ?? (method === 'POST' ? newId() : undefined)});
const signedOut = (method: string, url: string, body?: unknown) => callApi('', method, url, {body, key: null});

const rpc = (id: number | undefined, method: string, params: Record<string, unknown> = {}) => ({jsonrpc: '2.0', ...(id === undefined ? {} : {id}), method, params});
const toolCall = (id: number | undefined, name: string, args: Record<string, unknown> = {}) => rpc(id, 'tools/call', {name, arguments: args});

/** One raw POST to the route, with any headers and body a client could send. */
async function raw(token: string | null, body: BodyInit | null, headers: Record<string, string> = {}) {
  const sent = new Headers({'content-type': 'application/json', accept: MCP_ACCEPT, ...headers});
  if (token !== null) {
    sent.set('authorization', `Bearer ${token}`);
  }
  const init: RequestInit & {duplex?: 'half'} = {method: 'POST', headers: sent, body};
  if (body instanceof ReadableStream) {
    init.duplex = 'half';
  }
  const response = await mcpRoute.POST(new Request(MCP_URL, init));
  const text = await response.text();
  return {status: response.status, text, body: text ? JSON.parse(text) : null};
}

/** A tool call: the tool result with its text read back as the route's JSON. */
async function tool(token: string, name: string, args: Record<string, unknown> = {}) {
  const answer = await raw(token, JSON.stringify(toolCall(1, name, args)));
  expect(answer.status).toBe(200);
  const {content, isError} = answer.body.result as {content: {type: string; text: string}[]; isError?: boolean};
  return {isError: Boolean(isError), answer: JSON.parse(content[0].text), text: content[0].text};
}

/** A body streamed in chunks with no Content-Length, as a chunked upload arrives. */
function streamed(text: string): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  const chunk = 64 * 1024;
  let offset = 0;
  return new ReadableStream({
    pull(controller) {
      if (offset >= bytes.length) {
        controller.close();
        return;
      }
      controller.enqueue(bytes.slice(offset, offset + chunk));
      offset += chunk;
    },
  });
}

describe('[89] MCP server: adversarial', () => {
  let workspaceId: string;
  let ownerId: string;
  let adminId: string;
  let tokens: {admin: string; member: string; otherAdmin: string};

  beforeEach(async () => {
    t = await createTestDb();
    vi.stubGlobal('fetch', fakeRegistry({latest: {'left-pad': '1.3.0', 'right-pad': '1.0.0'}}).fetch);
    const first = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP);
    workspaceId = first.workspaceId;
    adminId = first.userId;
    await addUser(t.db, workspaceId, {name: 'Riley Member', email: 'riley@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    const otherWorkspaceId = newId();
    await t.db.insert(workspaces).values({id: otherWorkspaceId, name: 'Fabrikam', slug: 'fabrikam'});
    await addUser(t.db, otherWorkspaceId, {name: 'Quinn Admin', email: 'quinn@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    const token = async (email: string) => (await signIn(t.db, {email, password: PASSWORD})).token;
    tokens = {admin: await token('morgan@example.test'), member: await token('riley@example.test'), otherAdmin: await token('quinn@example.test')};
    ownerId = (await callApi(tokens.admin, 'POST', '/api/people', {body: {name: 'Avery Owner', email: 'avery@example.test'}})).body.person.id;
  });

  async function connect(approver: string, agentName = 'Claude'): Promise<string> {
    const {userCode, pollToken} = (await signedOut('POST', '/api/agent-connections', {agentName})).body.request;
    expect((await callApi(approver, 'POST', `/api/agent-connections/requests/${userCode}/decision`, {body: {decision: 'approve'}})).status).toBe(200);
    return (await signedOut('POST', '/api/agent-connections/token', {pollToken})).body.token as string;
  }

  const addApp = async (token: string, name = 'Customer Portal') =>
    (await callApi(token, 'POST', '/api/apps', {body: {name, kind: APP_KIND.inHouse, ownerId}})).body.app as {id: string; name: string};
  const appNames = async () => (await t.db.select({name: apps.name}).from(apps).where(eq(apps.workspaceId, workspaceId))).map((row) => row.name).sort();

  it('ADV89-1 AC2: an assistant using only the MCP tools can add the first application of a new workspace, its owner already in People', async () => {
    // The workspace has Avery Owner in People and no applications yet: the first thing a new user asks an assistant to do.
    const agent = await connect(tokens.admin);
    const reads = [
      await tool(agent, MCP_TOOL.currentWorkspace),
      await tool(agent, MCP_TOOL.listApplications),
      await tool(agent, MCP_TOOL.listApplications, {state: 'archived'}),
      await tool(agent, MCP_TOOL.listNotices),
      // [89] Lead's decision: the people tools; add_application's ownerId now points here.
      await tool(agent, MCP_TOOL.listPeople),
    ];
    // add_application says "ownerId is a person's id from list_people": try every id any tool answered.
    const candidates = [...new Set(reads.flatMap((read) => read.text.match(UUID) ?? []))];
    const attempts = [];
    for (const candidate of candidates) {
      attempts.push(await tool(agent, MCP_TOOL.addApplication, {name: 'Harbour Bookings', kind: APP_KIND.inHouse, ownerId: candidate}));
    }
    // Through REST the guide's step 4.1 finds the owner in GET /api/people, which the agent may call.
    expect((await callApi(agent, 'GET', '/api/people')).body.people.map((person: {id: string}) => person.id)).toContain(ownerId);
    expect(attempts.some((attempt) => !attempt.isError)).toBe(true);
  });

  it('ADV89-2 the 401 comes before every protocol check: Accept, Content-Type, protocol version, size and batches', async () => {
    const list = JSON.stringify(rpc(1, 'tools/list'));
    const answers = [
      await raw(null, list, {accept: 'text/html'}),
      await raw(null, list, {'content-type': 'text/plain'}),
      await raw(null, list, {'mcp-protocol-version': '1999-01-01'}),
      await raw(null, '{not json'),
      await raw(null, JSON.stringify([rpc(1, 'tools/list'), rpc(2, 'tools/list')])),
      await raw(null, streamed(' '.repeat(MCP_REQUEST_MAX_BYTES + 1))),
      await raw(`${tokens.admin}, Bearer ${tokens.otherAdmin}`, list),
    ];
    expect(answers.map((answer) => answer.status)).toEqual(answers.map(() => 401));
  });

  it('ADV89-3 an appId shaped as a path (.., ., empty, slashes, query, fragment) reaches no other route and writes nothing', async () => {
    const app = await addApp(tokens.admin);
    const agent = await connect(tokens.admin);
    const shapes = ['..', '.', '', `${app.id}/..`, `../${app.id}`, `../../workspace`, `${app.id}%2F..`, `${app.id}?id=${app.id}`, `${app.id}#x`, ` ${app.id}`];
    for (const appId of shapes) {
      const access = await tool(agent, MCP_TOOL.recordAccess, {appId, email: 'eve@example.test', name: 'Eve Smuggler'});
      const packages = await tool(agent, MCP_TOOL.recordPackages, {appId, buildId: 'b1', commit: 'c1', packages: [{ecosystem: 'npm', name: 'left-pad', version: '1.3.0'}]});
      expect([access.answer.status, packages.answer.status], appId).toEqual([404, 404]);
    }
    expect(await t.db.select().from(appAccess)).toEqual([]);
    expect(await t.db.select().from(deployReports)).toEqual([]);
    expect(await t.db.select().from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.agentChanged))).toEqual([]);
  });

  it('ADV89-4 batches: over 100 messages, initialize with a call, or a call sent as a notification write nothing; a Member agent batch is refused per call', async () => {
    const agent = await connect(tokens.admin);
    const add = (id: number | undefined, name: string) => toolCall(id, MCP_TOOL.addApplication, {name, kind: APP_KIND.inHouse, ownerId});
    const tooMany = await raw(agent, JSON.stringify(Array.from({length: 101}, (_, index) => add(index + 1, `Batch ${index}`))));
    expect(tooMany.status).toBe(400);
    const withInit = await raw(agent, JSON.stringify([rpc(1, 'initialize', {protocolVersion: '2025-06-18', capabilities: {}, clientInfo: {name: 'x', version: '1'}}), add(2, 'Init Smuggle')]));
    expect(withInit.status).toBe(400);
    const notification = await raw(agent, JSON.stringify(add(undefined, 'Fire And Forget')));
    expect(notification.status).toBe(202);
    expect(await appNames()).toEqual([]);

    const app = await addApp(tokens.admin);
    const memberAgent = await connect(tokens.member);
    const access = (id: number, email: string) => toolCall(id, MCP_TOOL.recordAccess, {appId: app.id, email, name: 'Jordan Analyst'});
    // [89] Lead's decision: batches are refused whole (400), one message per request; each call alone is refused 403.
    const batch = await raw(memberAgent, JSON.stringify([access(1, 'jordan@example.test'), access(2, 'sam@example.test')]));
    expect(batch.status).toBe(400);
    expect(batch.body.error.code).toBe(JSON_RPC_INVALID_REQUEST);
    const alone = [await raw(memberAgent, JSON.stringify(access(1, 'jordan@example.test'))), await raw(memberAgent, JSON.stringify(access(2, 'sam@example.test')))];
    expect(alone.map((reply) => [reply.body.result.isError, JSON.parse(reply.body.result.content[0].text).status])).toEqual([
      [true, 403],
      [true, 403],
    ]);
    expect(await t.db.select().from(appAccess)).toEqual([]);
  });

  it('ADV89-5 a client Idempotency-Key header is not passed through: it cannot replay or collide with an earlier REST write', async () => {
    const key = newId();
    const first = await callApi(tokens.admin, 'POST', '/api/apps', {body: {name: 'Customer Portal', kind: APP_KIND.inHouse, ownerId}, idempotencyKey: key});
    expect(first.status).toBe(201);
    const agent = await connect(tokens.admin);
    const answer = await raw(agent, JSON.stringify(toolCall(1, MCP_TOOL.addApplication, {name: 'Billing Portal', kind: APP_KIND.inHouse, ownerId})), {'idempotency-key': key});
    expect(JSON.parse(answer.body.result.content[0].text).app.name).toBe('Billing Portal');
    expect(await appNames()).toEqual(['Billing Portal', 'Customer Portal']);
  });

  it('ADV89-6 the body cap: exactly MCP_REQUEST_MAX_BYTES is read, one byte more is a 413 even with no Content-Length, and nothing is written', async () => {
    const agent = await connect(tokens.admin);
    const sized = (name: string, size: number) => {
      const bare = JSON.stringify(toolCall(1, MCP_TOOL.addApplication, {name, kind: APP_KIND.inHouse, ownerId, padding: ''}));
      return JSON.stringify(toolCall(1, MCP_TOOL.addApplication, {name, kind: APP_KIND.inHouse, ownerId, padding: 'x'.repeat(size - bare.length)}));
    };
    const atLimit = sized('At The Limit', MCP_REQUEST_MAX_BYTES);
    expect(atLimit.length).toBe(MCP_REQUEST_MAX_BYTES);
    expect((await raw(agent, streamed(atLimit))).status).toBe(200);
    const over = sized('Over The Limit', MCP_REQUEST_MAX_BYTES + 1);
    expect((await raw(agent, streamed(over))).status).toBe(413);
    expect(await appNames()).toEqual(['At The Limit']);
  }, 60_000);

  it("ADV89-7 AC3: access an Admin's agent records through MCP is the agent's in every record, like REST", async () => {
    const app = await addApp(tokens.admin);
    const agent = await connect(tokens.admin);
    const recorded = await tool(agent, MCP_TOOL.recordAccess, {appId: app.id, email: 'jordan@example.test', name: 'Jordan Analyst', note: 'Reader in Azure'});
    expect(recorded.isError).toBe(false);
    const [row] = await t.db.select({addedBy: appAccess.addedBy, addedByUserId: appAccess.addedByUserId, source: appAccess.source}).from(appAccess);
    expect(row).toEqual({addedBy: 'Morgan Admin via Claude', addedByUserId: adminId, source: 'api'});
    const events = await t.db
      .select({action: auditEvents.action, actor: auditEvents.actor, actorUserId: auditEvents.actorUserId, call: auditEvents.toValue})
      .from(auditEvents)
      .where(and(eq(auditEvents.workspaceId, workspaceId), eq(auditEvents.actor, 'Morgan Admin via Claude')));
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({action: AUDIT_ACTION.accessAdded, actorUserId: adminId}),
        {action: AUDIT_ACTION.agentChanged, actor: 'Morgan Admin via Claude', actorUserId: adminId, call: `POST /api/apps/${app.id}/access`},
      ]),
    );
  });

  it("ADV89-8 D23: an agent's production deploy report through MCP adds and updates and removes nothing", async () => {
    const app = await addApp(tokens.admin);
    const fullKey = (await createApiKey(t.db, workspaceId, 'Pipeline')).key;
    const both = [
      {ecosystem: 'npm', name: 'left-pad', version: '1.2.0'},
      {ecosystem: 'npm', name: 'right-pad', version: '1.0.0'},
    ];
    expect((await callApi(fullKey, 'POST', `/api/apps/${app.id}/deploy-reports`, {body: {buildId: 'b1', commit: 'c1', packages: both}})).status).toBe(201);
    const agent = await connect(tokens.admin);
    const report = await tool(agent, MCP_TOOL.recordPackages, {appId: app.id, buildId: 'b2', commit: 'c2', environment: 'production', packages: [{ecosystem: 'npm', name: 'left-pad', version: '1.3.0'}]});
    expect(report.isError).toBe(false);
    const rows = await t.db.select({name: appDependencies.name, version: appDependencies.currentVersion}).from(appDependencies).where(eq(appDependencies.appId, app.id));
    expect(rows.sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      {name: 'left-pad', version: '1.3.0'},
      {name: 'right-pad', version: '1.0.0'},
    ]);
  });

  it('ADV89-12 an assistant on the API key fallback (AC1): its record_packages report, which the tool says "removes nothing", removes nothing', async () => {
    const app = await addApp(tokens.admin);
    const pipelineKey = (await createApiKey(t.db, workspaceId, 'Pipeline')).key;
    const both = [
      {ecosystem: 'npm', name: 'left-pad', version: '1.2.0'},
      {ecosystem: 'npm', name: 'right-pad', version: '1.0.0'},
    ];
    expect((await callApi(pipelineKey, 'POST', `/api/apps/${app.id}/deploy-reports`, {body: {buildId: 'b1', commit: 'c1', packages: both}})).status).toBe(201);
    // The assistant read one package from the project and sends it; environment left out (the tool says: default production).
    const assistantKey = (await createApiKey(t.db, workspaceId, 'Claude Desktop')).key;
    const description = (await raw(assistantKey, JSON.stringify(rpc(1, 'tools/list')))).body.result.tools.find((entry: {name: string}) => entry.name === MCP_TOOL.recordPackages).description;
    expect(description).toContain('removes nothing');
    const report = await tool(assistantKey, MCP_TOOL.recordPackages, {appId: app.id, buildId: 'b2', commit: 'c2', packages: [{ecosystem: 'npm', name: 'left-pad', version: '1.3.0'}]});
    expect(report.isError).toBe(false);
    const names = (await t.db.select({name: appDependencies.name}).from(appDependencies).where(eq(appDependencies.appId, app.id))).map((row) => row.name).sort();
    expect(names).toEqual(['left-pad', 'right-pad']);
  });

  it('ADV89-9 a deploy key bound to one application gets through MCP exactly what it gets through REST', async () => {
    const mine = await addApp(tokens.admin, 'Customer Portal');
    const other = await addApp(tokens.admin, 'Billing Portal');
    const deployKey = (await createApiKey(t.db, workspaceId, 'Portal deploys', {scopes: [API_KEY_SCOPE.deploysWrite], appId: mine.id})).key;
    const report = {buildId: 'b1', commit: 'c1', packages: [{ecosystem: 'npm', name: 'left-pad', version: '1.3.0'}]};
    expect((await tool(deployKey, MCP_TOOL.recordPackages, {appId: other.id, ...report})).answer.status).toBe(404);
    expect((await tool(deployKey, MCP_TOOL.currentWorkspace)).answer.status).toBe(403);
    expect((await tool(deployKey, MCP_TOOL.listApplications)).answer.status).toBe(403);
    expect((await tool(deployKey, MCP_TOOL.recordAccess, {appId: mine.id, email: 'eve@example.test', name: 'Eve'})).answer.status).toBe(403);
    expect((await tool(deployKey, MCP_TOOL.recordPackages, {appId: mine.id, ...report})).isError).toBe(false);
    expect((await t.db.select({appId: deployReports.appId}).from(deployReports)).map((row) => row.appId)).toEqual([mine.id]);
  });

  it('ADV89-10 docs/api.md: "A refused or failed call is a tool result with isError": an appId the route cannot be called with is one too', async () => {
    const agent = await connect(tokens.admin);
    // JSON can carry a lone surrogate; encodeURIComponent cannot encode one.
    const body = `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"${MCP_TOOL.recordAccess}","arguments":{"appId":"\\ud800","email":"eve@example.test","name":"Eve"}}}`;
    const answer = await raw(agent, body);
    expect(answer.status).toBe(200);
    expect(answer.body.error).toBeUndefined();
    expect(answer.body.result).toMatchObject({isError: true});
  });

  it('ADV89-11 documents: a retried add_application (its answer was lost) is refused as a name clash, not answered as the first save was', async () => {
    const agent = await connect(tokens.admin);
    const args = {name: 'Customer Portal', kind: APP_KIND.inHouse, ownerId};
    const first = await tool(agent, MCP_TOOL.addApplication, args);
    const retry = await tool(agent, MCP_TOOL.addApplication, args);
    expect(first.isError).toBe(false);
    expect(retry).toMatchObject({isError: true, answer: {status: 400}});
    expect(await appNames()).toEqual(['Customer Portal']);
  });
});
