import {randomBytes} from 'node:crypto';
import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, AUDIT_ACTION, GITHUB_API_URL} from '@/lib/constants';
import {callApi as callApiOnce, type RequestOptions} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {appDependencies, appIcons, appRepositories, auditEvents, deployReports, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {signIn} from '@/lib/services/sessions';
import {fakeRegistry} from '@/lib/services/test/fake-registry';
import {fakeWebsites, html, png} from '@/lib/services/test/fake-websites';
import {createFirstAdmin} from '@/lib/services/users';

let t: TestDb;
let sites = fakeWebsites({pages: {}});

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));
vi.mock('@/lib/services/icon-network', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/services/icon-network')>()),
  nodeIconNetwork: {resolve: (host: string, signal: AbortSignal) => sites.network.resolve(host, signal), get: (url: URL, address: string, signal: AbortSignal) => sites.network.get(url, address, signal)},
}));

/**
 * [85] Adversarial review of agent.changed in the change's own transaction, through the real routes (PGlite). Fictional
 * data only. ADV85-11 to ADV85-13 and ADV85-14 were REASONED; the product owner ruled on them:
 * - choosing initials again when they already show is no change (ADV85-11);
 * - a repository re-read or an icon re-fetch is a change, even with the same packages or bytes: it moves the "Last
 *   read" time or the icon's version that people see (ADV85-12, ADV85-13);
 * - a failed repository read that stores its reason is a change, as a failed icon fetch is (ADV85-14, ADV85-15).
 * The rest hold the code to AC1 (no change without its event) on every route that records.
 */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const TOKEN = 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop';
const SITE = 'https://atlas.example';
const lockOf = (deps: Record<string, string>) =>
  JSON.stringify({
    lockfileVersion: 3,
    packages: {'': {dependencies: Object.fromEntries(Object.keys(deps).map((name) => [name, `^${deps[name]}`]))}, ...Object.fromEntries(Object.entries(deps).map(([name, version]) => [`node_modules/${name}`, {version}]))},
  });
const callApi = (token: string, method: string, url: string, options: RequestOptions = {}) =>
  callApiOnce(token, method, url, {...options, idempotencyKey: options.idempotencyKey ?? (method === 'POST' ? newId() : undefined)});
const signedOut = (method: string, url: string, body?: unknown) => callApi('', method, url, {body, key: null});
const npm = (name: string, version: string) => ({ecosystem: 'npm', name, version});

describe('ADV85 agent.changed in the change\'s own transaction (adversarial)', () => {
  let admin: string;
  let agent: string;
  let appId: string;
  let workspaceId: string;
  let lock = lockOf({react: '19.1.0', lodash: '4.17.21'});
  let githubDown = false;

  beforeEach(async () => {
    t = await createTestDb();
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    lock = lockOf({react: '19.1.0', lodash: '4.17.21'});
    githubDown = false;
    const registry = fakeRegistry({latest: {express: '4.21.2', react: '19.1.0', lodash: '4.17.21'}});
    vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith(GITHUB_API_URL) && githubDown) return new Response('{"message":"Bad credentials"}', {status: 401});
      if (url === `${GITHUB_API_URL}/repos/octo-org/portal`) return Response.json({default_branch: 'main', pushed_at: '2026-11-27T10:00:00Z', archived: false});
      if (url === `${GITHUB_API_URL}/repos/octo-org/portal/contents/package-lock.json?ref=main`) return new Response(lock);
      if (url.startsWith(GITHUB_API_URL)) return new Response('{"message":"Not Found"}', {status: 404});
      return registry.fetch(url, init);
    });
    sites = fakeWebsites({dns: {'atlas.example': ['93.184.216.34']}, pages: {[`${SITE}/`]: html('<link rel="icon" href="/i.png">'), [`${SITE}/i.png`]: png()}});
    workspaceId = (await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP)).workspaceId;
    admin = (await signIn(t.db, {email: 'morgan@example.test', password: PASSWORD})).token;
    const owner = (await callApi(admin, 'POST', '/api/people', {body: {name: 'Avery Owner', email: 'avery.owner@example.test'}})).body.person;
    appId = (await callApi(admin, 'POST', '/api/apps', {body: {name: 'Harbour Bookings', kind: APP_KIND.inHouse, ownerId: owner.id, websiteUrl: SITE}})).body.app.id;
    const {userCode, pollToken} = (await signedOut('POST', '/api/agent-connections', {agentName: 'Claude'})).body.request;
    await callApi(admin, 'POST', `/api/agent-connections/requests/${userCode}/decision`, {body: {decision: 'approve'}});
    agent = (await signedOut('POST', '/api/agent-connections/token', {pollToken})).body.token as string;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const agentCalls = async () =>
    (await t.db.select({call: auditEvents.toValue}).from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.agentChanged)).orderBy(auditEvents.seq)).map((row) => row.call);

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

  async function linkRepository(): Promise<string> {
    const credential = (await callApi(admin, 'POST', '/api/settings/source-credentials', {body: {label: 'Read-only', token: TOKEN}})).body.credential;
    const linked = await callApi(admin, 'POST', `/api/apps/${appId}/repository`, {body: {owner: 'octo-org', name: 'portal', credentialId: credential.id}});
    expect(linked.body.sync).toMatchObject({isOk: true});
    return credential.id as string;
  }
  const depNames = async () => (await t.db.select({name: appDependencies.name}).from(appDependencies).where(eq(appDependencies.appId, appId))).map((row) => row.name).sort();

  // ---- AC2 probes: a repeat whose only effect is a new timestamp ----

  it('ADV85-11 AC2: an agent choosing initials again, when initials are already chosen, writes no second agent.changed event', async () => {
    expect((await callApi(agent, 'POST', `/api/apps/${appId}/icon/initials`)).body.app).toMatchObject({hasIcon: false, iconFailure: null});
    const again = await callApi(agent, 'POST', `/api/apps/${appId}/icon/initials`);
    expect(again.body.app).toMatchObject({hasIcon: false, iconFailure: null});
    expect(await agentCalls()).toEqual([`POST /api/apps/${appId}/icon/initials`]);
  }, 60_000);

  it('ADV85-12 (ruled a change): an agent re-syncing a repository whose manifest did not change writes an event each time, as the read time moves', async () => {
    await linkRepository();
    const first = await callApi(agent, 'POST', `/api/apps/${appId}/repository/sync`);
    expect(first.body.sync).toMatchObject({isOk: true});
    const before = await depNames();
    const again = await callApi(agent, 'POST', `/api/apps/${appId}/repository/sync`);
    expect(again.body.sync).toMatchObject({isOk: true});
    expect(await depNames()).toEqual(before);
    expect(await agentCalls()).toEqual([`POST /api/apps/${appId}/repository/sync`, `POST /api/apps/${appId}/repository/sync`]);
  }, 60_000);

  it('ADV85-13 (ruled a change): an agent fetching the icon again after the minute writes an event, even for the same icon; within the minute it writes none', async () => {
    expect((await callApi(agent, 'POST', `/api/apps/${appId}/icon/refresh`)).body.app).toMatchObject({hasIcon: true});
    // Within the minute: no fetch, no event (holds).
    expect(await agentCalls()).toEqual([]);
    const [before] = await t.db.select({bytes: appIcons.bytes}).from(appIcons).where(eq(appIcons.appId, appId));
    await t.db.update(appIcons).set({fetchedAt: new Date(Date.now() - 120_000)}).where(eq(appIcons.appId, appId));
    expect((await callApi(agent, 'POST', `/api/apps/${appId}/icon/refresh`)).body.app).toMatchObject({hasIcon: true});
    const [after] = await t.db.select({bytes: appIcons.bytes}).from(appIcons).where(eq(appIcons.appId, appId));
    expect(after.bytes).toEqual(before.bytes);
    expect(await agentCalls()).toEqual([`POST /api/apps/${appId}/icon/refresh`]);
  }, 60_000);

  // ---- the failed-read path of repository/sync ----

  it('ADV85-14 (ruled a change): an agent\'s sync whose read fails stores the failure on the repository and writes its agent.changed event', async () => {
    await linkRepository();
    githubDown = true;
    const synced = await callApi(agent, 'POST', `/api/apps/${appId}/repository/sync`);
    expect(synced.status).toBe(200);
    expect(synced.body.sync.isOk).toBe(false);
    const [repo] = await t.db.select({syncError: appRepositories.syncError}).from(appRepositories).where(eq(appRepositories.appId, appId));
    expect(repo.syncError).not.toBeNull();
    expect(await agentCalls()).toEqual([`POST /api/apps/${appId}/repository/sync`]);
  }, 60_000);

  it('ADV85-14b control: an agent\'s icon fetch that fails stores the failure and does write an agent.changed event', async () => {
    await t.db.update(appIcons).set({fetchedAt: new Date(Date.now() - 120_000)}).where(eq(appIcons.appId, appId));
    sites = fakeWebsites({dns: {'atlas.example': ['93.184.216.34']}, pages: {}, down: ['atlas.example']});
    const refreshed = await callApi(agent, 'POST', `/api/apps/${appId}/icon/refresh`);
    expect(refreshed.body.app).toMatchObject({hasIcon: false, iconFailure: 'unreachable'});
    expect(await agentCalls()).toEqual([`POST /api/apps/${appId}/icon/refresh`]);
  }, 60_000);

  it('ADV85-15 AC1: an agent\'s sync whose event cannot be written keeps nothing: no imported dependency and no stored failure', async () => {
    await linkRepository();
    lock = lockOf({react: '19.1.0', lodash: '4.17.21', express: '4.21.2'});
    await failAgentEvents();
    const errors = quiet();
    const synced = await callApi(agent, 'POST', `/api/apps/${appId}/repository/sync`);
    errors.mockRestore();
    expect(await depNames()).toEqual(['lodash', 'react']);
    expect(await agentCalls()).toEqual([]);
    const [repo] = await t.db.select({syncError: appRepositories.syncError}).from(appRepositories).where(eq(appRepositories.appId, appId));
    expect({status: synced.status, syncError: repo.syncError}).toEqual({status: 500, syncError: null});
  }, 60_000);

  // ---- AC1 on the other agent-reachable writes ----

  it('ADV85-16 AC1: when the event cannot be written, the agent\'s icon refresh and initials keep nothing', async () => {
    await t.db.update(appIcons).set({fetchedAt: new Date(Date.now() - 120_000)}).where(eq(appIcons.appId, appId));
    const [before] = await t.db.select().from(appIcons).where(eq(appIcons.appId, appId));
    await failAgentEvents();
    const errors = quiet();
    const refreshed = await callApi(agent, 'POST', `/api/apps/${appId}/icon/refresh`);
    const initials = await callApi(agent, 'POST', `/api/apps/${appId}/icon/initials`);
    errors.mockRestore();
    expect([refreshed.status, initials.status]).toEqual([500, 500]);
    const [after] = await t.db.select().from(appIcons).where(eq(appIcons.appId, appId));
    expect(after).toEqual(before);
  }, 60_000);

  it('ADV85-17 AC1: an agent\'s staging deploy report (facts only) is kept only with its event', async () => {
    await failAgentEvents();
    const errors = quiet();
    const sent = await callApi(agent, 'POST', `/api/apps/${appId}/deploy-reports`, {body: {buildId: '77', environment: 'staging', commit: 'abc1234', packages: [npm('express', '4.21.2')]}, idempotencyKey: null});
    errors.mockRestore();
    expect(sent.status).toBe(500);
    expect(await t.db.select().from(deployReports)).toEqual([]);
  }, 60_000);

  // ---- two calls at once ----

  it('ADV85-18: the same build sent twice at once by an agent is one report and one event', async () => {
    const body = {buildId: '500', environment: 'production', commit: 'abc1234', packages: [npm('express', '4.21.2')]};
    const both = await Promise.all([0, 1].map(() => callApi(agent, 'POST', `/api/apps/${appId}/deploy-reports`, {body, idempotencyKey: null})));
    expect(both.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(await t.db.select().from(deployReports)).toHaveLength(1);
    expect(await agentCalls()).toEqual([`POST /api/apps/${appId}/deploy-reports`]);
  }, 60_000);

  it('ADV85-19: two dismissals at once are one event; a human\'s dismissal first means the agent\'s writes none', async () => {
    await Promise.all([0, 1].map(() => callApi(agent, 'POST', '/api/onboarding/dismiss')));
    expect(await agentCalls()).toEqual(['POST /api/onboarding/dismiss']);
    await t.db.update(workspaces).set({checklistDismissedAt: null}).where(eq(workspaces.id, workspaceId));
    await callApi(admin, 'POST', '/api/onboarding/dismiss');
    await callApi(agent, 'POST', '/api/onboarding/dismiss');
    expect(await agentCalls()).toEqual(['POST /api/onboarding/dismiss']);
  }, 60_000);
});
