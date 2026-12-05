import {readdirSync, readFileSync, statSync} from 'node:fs';
import {join} from 'node:path';
import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, AUDIT_ACTION, CSV_CONTENT_TYPE} from '@/lib/constants';
import {callApi as callApiOnce, type RequestOptions} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {auditEvents, deployReports, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {signIn} from '@/lib/services/sessions';
import {fakeRegistry} from '@/lib/services/test/fake-registry';
import {createFirstAdmin} from '@/lib/services/users';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/**
 * [85] An AI agent's change through a route that is safe to repeat (no Idempotency-Key) and its `agent.changed` audit
 * event ([59]) are saved in one transaction, and only when the call wrote something. Through the routes (PGlite).
 * Fictional data only.
 */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const CSV = ['name,kind,supplier,owner_name,owner_email', 'Fabrikam Drive,saas,Fabrikam,Blake Backup,blake@example.test'].join('\n');
const callApi = (token: string, method: string, url: string, options: RequestOptions = {}) =>
  callApiOnce(token, method, url, {...options, idempotencyKey: options.idempotencyKey ?? (method === 'POST' ? newId() : undefined)});
const signedOut = (method: string, url: string, body?: unknown) => callApi('', method, url, {body, key: null});
const npm = (name: string, version: string) => ({ecosystem: 'npm', name, version});
const report = (buildId: string) => ({buildId, environment: 'production', commit: '9f2c4e1a7b', packages: [npm('express', '4.21.2')]});

/** Safe-to-repeat routes an agent can reach that save the caller's data: each passes `recordChange` to its service. */
const RECORDING_ROUTES = [
  'src/app/api/apps/[id]/deploy-reports/post-deploy-report.ts',
  'src/app/api/apps/[id]/icon/initials/route.ts',
  'src/app/api/apps/[id]/icon/refresh/route.ts',
  'src/app/api/apps/[id]/repository/sync/route.ts',
  'src/app/api/onboarding/dismiss/route.ts',
];
/** Safe-to-repeat routes an agent can reach that save nothing of the caller's (a dry run, a re-check): no event. */
const SAVES_NOTHING_ROUTES = ['src/app/api/apps/[id]/dependencies/refresh/route.ts', 'src/app/api/apps/[id]/hosting/refresh/route.ts', 'src/app/api/apps/import/dry-run/route.ts'];
const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : name.endsWith('.ts') && !name.endsWith('.test.ts') ? [path] : [];
  });

describe('[85] an AI agent\'s safe-to-repeat changes are audited in their own transaction', () => {
  let admin: string;
  let agent: string;
  let appId: string;
  let workspaceId: string;

  beforeEach(async () => {
    t = await createTestDb();
    vi.stubGlobal('fetch', fakeRegistry({latest: {express: '4.21.2'}}).fetch);
    workspaceId = (await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP)).workspaceId;
    admin = (await signIn(t.db, {email: 'morgan@example.test', password: PASSWORD})).token;
    const owner = (await callApi(admin, 'POST', '/api/people', {body: {name: 'Avery Owner', email: 'avery.owner@example.test'}})).body.person;
    appId = (await callApi(admin, 'POST', '/api/apps', {body: {name: 'Harbour Bookings', kind: APP_KIND.inHouse, ownerId: owner.id}})).body.app.id;
    const {userCode, pollToken} = (await signedOut('POST', '/api/agent-connections', {agentName: 'Claude'})).body.request;
    await callApi(admin, 'POST', `/api/agent-connections/requests/${userCode}/decision`, {body: {decision: 'approve'}});
    agent = (await signedOut('POST', '/api/agent-connections/token', {pollToken})).body.token as string;
  });

  afterEach(() => vi.unstubAllGlobals());

  const agentCalls = async () =>
    (await t.db.select({call: auditEvents.toValue}).from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.agentChanged)).orderBy(auditEvents.seq)).map((row) => row.call);

  /** The database refuses every `agent.changed` event from now on, as if the process died before writing it. */
  async function failAgentEvents(): Promise<void> {
    await t.client.exec(`
      create function test_refuse_agent_events() returns trigger language plpgsql as $$
      begin
        if new.action = '${AUDIT_ACTION.agentChanged}' then
          raise exception 'terminating connection due to administrator command';
        end if;
        return new;
      end $$;
      create trigger test_refuse_agent_events before insert on audit_events for each row execute function test_refuse_agent_events();
    `);
  }

  const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => undefined);

  it('AC1: an agent\'s deploy report is kept only with its agent.changed event: when the event cannot be written, the report is not kept either', async () => {
    await failAgentEvents();
    const errors = quiet();
    const sent = await callApi(agent, 'POST', `/api/apps/${appId}/deploy-reports`, {body: report('412'), idempotencyKey: null});
    errors.mockRestore();
    expect(sent.status).toBe(500);
    expect(await t.db.select().from(deployReports)).toEqual([]);
  });

  it('AC2: an agent sending the same build again changes nothing, so it writes no second agent.changed event', async () => {
    const first = await callApi(agent, 'POST', `/api/apps/${appId}/deploy-reports`, {body: report('412'), idempotencyKey: null});
    const again = await callApi(agent, 'POST', `/api/apps/${appId}/deploy-reports`, {body: report('412'), idempotencyKey: null});
    expect([first.status, again.status]).toEqual([201, 200]);
    expect(await agentCalls()).toEqual([`POST /api/apps/${appId}/deploy-reports`]);
  });

  it('edge: an agent\'s import dry run and dependency re-check save nothing of the caller\'s, so they write no agent.changed event', async () => {
    expect((await callApi(agent, 'POST', '/api/apps/import/dry-run', {body: CSV, headers: {'content-type': CSV_CONTENT_TYPE}})).status).toBe(200);
    expect((await callApi(agent, 'POST', `/api/apps/${appId}/dependencies/refresh`)).status).toBe(200);
    expect(await agentCalls()).toEqual([]);
  });

  it('edge: dismissing the checklist twice and choosing initials are audited once each, as an agent\'s changes', async () => {
    expect((await callApi(agent, 'POST', '/api/onboarding/dismiss')).status).toBe(200);
    expect((await callApi(agent, 'POST', '/api/onboarding/dismiss')).status).toBe(200);
    expect((await callApi(agent, 'POST', `/api/apps/${appId}/icon/initials`)).status).toBe(200);
    expect(await agentCalls()).toEqual(['POST /api/onboarding/dismiss', `POST /api/apps/${appId}/icon/initials`]);
  });

  it('edge: every safe-to-repeat route an AI agent can reach either records its change or is listed as saving nothing', () => {
    const agentReachable = sourceFiles('src/app/api').filter((path) => {
      const source = readFileSync(path, 'utf8');
      return source.includes('isSafeToRepeat: true') && !source.includes('isAdminOnly: true') && !source.includes('isRefusedToAgents: true');
    });
    expect(agentReachable.sort()).toEqual([...RECORDING_ROUTES, ...SAVES_NOTHING_ROUTES].sort());
    expect(RECORDING_ROUTES.filter((path) => !readFileSync(path, 'utf8').includes('recordChange'))).toEqual([]);
  });

  it('edge: a one-statement change is kept only with its event too: when the event cannot be written, the checklist stays shown', async () => {
    await failAgentEvents();
    const errors = quiet();
    const dismissed = await callApi(agent, 'POST', '/api/onboarding/dismiss');
    errors.mockRestore();
    expect(dismissed.status).toBe(500);
    const [workspace] = await t.db.select({dismissedAt: workspaces.checklistDismissedAt}).from(workspaces).where(eq(workspaces.id, workspaceId));
    expect(workspace.dismissedAt).toBeNull();
  });
});
