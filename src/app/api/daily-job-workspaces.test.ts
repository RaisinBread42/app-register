import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, APPLICATIONS_REGISTER_SCOPES, DAILY_JOB_SCOPE, DEPLOY_REPORT_SCOPES, ENV, GITHUB_API_URL, MEMBER_ROLE, SOURCE_PROVIDER} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {createApiKey, revokeApiKey} from '@/lib/services/api-keys';
import {createApp} from '@/lib/services/apps';
import {createPerson} from '@/lib/services/people';
import {signIn} from '@/lib/services/sessions';
import {addCredential, linkRepository} from '@/lib/services/source-sync';
import {addUser, createFirstAdmin} from '@/lib/services/users';
import {createWorkspace} from '@/lib/services/workspaces';

let t: TestDb;
/** AC3: workspaces whose health refresh throws, as a database error or an unexpected answer would. */
const failing = vi.hoisted(() => new Set<string>());

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

vi.mock('@/lib/services/monitoring', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/services/monitoring')>();
  return {
    ...actual,
    refreshWorkspaceHealth: async (...args: Parameters<typeof actual.refreshWorkspaceHealth>) => {
      if (failing.has(args[1])) {
        // The kind of message a database error carries: it quotes the row, here an email.
        throw new Error('duplicate key value (riley@example.test) violates unique constraint');
      }
      return actual.refreshWorkspaceHealth(...args);
    },
  };
});

/**
 * [110] The nightly job (infra/main.bicep, refreshJob) posts to five routes with APP_REGISTER_API_KEY. Only that
 * operator credential runs each route's work for every workspace; every other key and every session keeps acting on its
 * own workspace. Through the handlers (PGlite) and against the OpenAPI spec. Fictional people, workspaces and tokens;
 * GitHub, npm and OSV are faked.
 */

/** The job's five calls, in the job's order. */
const DAILY_JOB_PATHS = ['/api/sources/sync', '/api/monitoring/refresh', '/api/notice-alerts/send', '/api/digests/send', '/api/retention/apply'];
const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const PEOPLE_AND_PLACES = ['Morgan', 'Blake', 'Avery', 'Riley', '@example.test', 'Harbour Client', 'Default'];

/** A fake GitHub that reads Northwind's repository and does not know the client's; every path asked for is kept. */
function fakeGitHub() {
  const asked: string[] = [];
  const send = (async (input: string | URL) => {
    const url = String(input).replace(GITHUB_API_URL, '');
    asked.push(url);
    if (url === '/repos/octo-org/portal') return Response.json({default_branch: 'main', pushed_at: '2026-12-04T10:00:00Z', archived: false});
    if (url === '/repos/octo-org/portal/contents/package.json?ref=main') return new Response(JSON.stringify({dependencies: {express: '4.21.2'}}));
    return new Response('{"message":"Not Found"}', {status: 404});
  }) as typeof fetch;
  return {send, asked};
}

type WorkspaceRun = {workspaceId: string; isOk: boolean; answer?: Record<string, unknown>; error?: string};
const byWorkspace = (body: {workspaces: WorkspaceRun[]}) => Object.fromEntries(body.workspaces.map(({workspaceId, ...run}) => [workspaceId, run]));

describe('[110] the nightly job reads every workspace', () => {
  let home: string;
  let client: string;
  let jobKey: string;
  let jobKeyId: string;
  let blakeSession: string;
  let github: ReturnType<typeof fakeGitHub>;

  beforeEach(async () => {
    vi.stubEnv(ENV.credentialsKey, randomBytes(32).toString('base64'));
    github = fakeGitHub();
    vi.stubGlobal('fetch', github.send);
    t = await createTestDb();
    const first = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP);
    home = first.workspaceId;
    // As on UAT: `npm run api-key:create -- "Jobs"` made the key for the default workspace, and the server holds the same value.
    ({key: jobKey, id: jobKeyId} = await createApiKey(t.db, home, 'Jobs'));
    vi.stubEnv(ENV.apiKey, jobKey);

    const avery = await createPerson(t.db, home, {name: 'Avery Owner', email: 'avery@example.test'});
    const portal = await createApp(t.db, home, {name: 'Northwind Portal', kind: APP_KIND.inHouse, ownerId: avery.id});
    const homeToken = await addCredential(t.db, home, {provider: SOURCE_PROVIDER.github, label: 'Northwind read-only', token: 'fictional_token_0123456789_northwind'}, SYSTEM_ACTOR);
    await linkRepository(t.db, home, portal.id, {provider: SOURCE_PROVIDER.github, owner: 'octo-org', name: 'portal', credentialId: homeToken.id});

    // A client's workspace, made in the app (a free sign-up), with its own Admin and a repository its token cannot read.
    client = (await createWorkspace(t.db, first.userId, 'Harbour Client')).id;
    await addUser(t.db, client, {name: 'Blake Admin', email: 'blake@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    blakeSession = (await signIn(t.db, {email: 'blake@example.test', password: PASSWORD})).token;
    const riley = await createPerson(t.db, client, {name: 'Riley Owner', email: 'riley@example.test'});
    const clientPortal = await createApp(t.db, client, {name: 'Client Portal', kind: APP_KIND.inHouse, ownerId: riley.id});
    const clientToken = await addCredential(t.db, client, {provider: SOURCE_PROVIDER.github, label: 'Client read-only', token: 'fictional_token_0123456789_harbour'}, SYSTEM_ACTOR);
    await linkRepository(t.db, client, clientPortal.id, {provider: SOURCE_PROVIDER.github, owner: 'octo-org', name: 'client-portal', credentialId: clientToken.id});
    github.asked.length = 0;
  });

  afterEach(() => {
    failing.clear();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('AC1: one run of the job covers every workspace: a second workspace\'s failing repository is tried, and all five calls answer each workspace', async () => {
    const sync = await callApi(jobKey, 'POST', '/api/sources/sync');
    expect(sync.status).toBe(200);
    expect(github.asked).toContain('/repos/octo-org/client-portal');
    // What the job's log shows: it ran for every workspace, and for how many.
    expect(sync.body).toMatchObject({scope: DAILY_JOB_SCOPE.all, workspaceCount: 2});
    expect(byWorkspace(sync.body)).toEqual({
      [home]: {isOk: true, answer: {sync: {synced: 1, failed: 0}, azure: null, entra: null}},
      [client]: {isOk: true, answer: {sync: {synced: 0, failed: 1}, azure: null, entra: null}},
    });
    for (const path of DAILY_JOB_PATHS.slice(1)) {
      const call = await callApi(jobKey, 'POST', path);
      expect(call.status, path).toBe(200);
      expect(call.body.scope, path).toBe(DAILY_JOB_SCOPE.all);
      expect(Object.keys(byWorkspace(call.body)).sort(), path).toEqual([home, client].sort());
    }
  }, 60_000);

  it('AC2: a workspace\'s own full-access key and an Admin\'s session still act on their own workspace only', async () => {
    const clientKey = (await createApiKey(t.db, client, 'Client scripts')).key;
    const homeScriptKey = (await createApiKey(t.db, home, 'Northwind scripts')).key;
    for (const [token, ownRepository, otherRepository] of [
      [clientKey, 'client-portal', 'portal'],
      [blakeSession, 'client-portal', 'portal'],
      [homeScriptKey, 'portal', 'client-portal'],
    ]) {
      github.asked.length = 0;
      for (const path of DAILY_JOB_PATHS) {
        const call = await callApi(token, 'POST', path);
        expect(call.status, path).toBe(200);
        // The answer it always gave: no scope, no list of workspaces.
        expect(call.body, path).not.toHaveProperty('scope');
        expect(call.body, path).not.toHaveProperty('workspaces');
      }
      expect(github.asked).toContain(`/repos/octo-org/${ownRepository}`);
      expect(github.asked).not.toContain(`/repos/octo-org/${otherRepository}`);
    }
  }, 60_000);

  it('AC3: one workspace failing never stops the others, and the call then answers 500 naming it by id', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    // The first workspace in the run fails: the client's, after it, still runs.
    failing.add(home);
    const refresh = await callApi(jobKey, 'POST', '/api/monitoring/refresh');
    expect(refresh.status).toBe(500);
    const runs = byWorkspace(refresh.body);
    expect(runs[home]).toEqual({isOk: false, error: 'Error'});
    expect(runs[client]).toMatchObject({isOk: true, answer: {refresh: {dependencies: expect.any(Object), hosting: expect.any(Object)}}});
    // Logged by workspace id, error name and code only: the message, which quotes an email, never.
    expect(logged).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({workspaceId: home, name: 'Error'}));
    expect(JSON.stringify([refresh.body, logged.mock.calls])).not.toContain('riley@example.test');
    // The job's other calls are not held back by it.
    expect((await callApi(jobKey, 'POST', '/api/notice-alerts/send')).status).toBe(200);
  }, 60_000);

  it('AC4: each answer gives counts per workspace by workspace id only, with no names or emails', async () => {
    for (const path of DAILY_JOB_PATHS) {
      const call = await callApi(jobKey, 'POST', path);
      for (const run of call.body.workspaces as WorkspaceRun[]) {
        expect(Object.keys(run).sort(), path).toEqual(['answer', 'isOk', 'workspaceId']);
      }
      for (const word of PEOPLE_AND_PLACES) {
        expect(JSON.stringify(call.body), `${path} ${word}`).not.toContain(word);
      }
    }
  }, 60_000);

  it('AC5: nothing new to set on UAT: the job, unchanged, sends its key to exactly these five calls, which the server recognises', () => {
    const bicep = readFileSync(path.join(process.cwd(), 'infra/main.bicep'), 'utf8');
    // The job sends its `ui-api-key` secret as the bearer, from the same variable the server compares it with.
    expect(bicep).toContain(`authorization:"Bearer "+process.env.${ENV.apiKey}`);
    expect(bicep).toContain(`{name: '${ENV.apiKey}', secretRef: 'ui-api-key'}`);
    const urls = [...bicep.matchAll(/value: 'https:\/\/[^']*?(\/api\/[a-z/-]+)'/g)].map((match) => match[1]);
    expect(urls).toEqual(DAILY_JOB_PATHS);
  });

  it('AC6: docs/architecture.md and docs/environments.md say the job covers every workspace and which credential allows it', () => {
    const architecture = readFileSync(path.join(process.cwd(), 'docs/architecture.md'), 'utf8');
    const environments = readFileSync(path.join(process.cwd(), 'docs/environments.md'), 'utf8');
    const row = environments.split('\n').find((line) => line.startsWith('| `APP_REGISTER_API_KEY` |')) ?? '';
    for (const text of [architecture, row]) {
      expect(text).toMatch(/every workspace/);
      expect(text).toMatch(/constant time/);
    }
    expect(architecture).toContain('APP_REGISTER_API_KEY');
  });

  it('security: an AI agent\'s session and restricted keys are refused on all five calls and reach no workspace', async () => {
    const {userCode, pollToken} = (await callApi('', 'POST', '/api/agent-connections', {body: {agentName: 'Claude'}, key: null})).body.request;
    expect((await callApi(blakeSession, 'POST', `/api/agent-connections/requests/${userCode}/decision`, {body: {decision: 'approve'}})).status).toBe(200);
    const agent = (await callApi('', 'POST', '/api/agent-connections/token', {body: {pollToken}, key: null})).body.token as string;
    const settingsKey = (await createApiKey(t.db, client, 'From Settings', {scopes: APPLICATIONS_REGISTER_SCOPES})).key;
    const [clientApp] = (await callApi(settingsKey, 'GET', '/api/apps')).body.apps;
    const deployKey = (await createApiKey(t.db, client, 'Client pipeline', {scopes: DEPLOY_REPORT_SCOPES, appId: clientApp.id})).key;
    for (const token of [agent, settingsKey, deployKey]) {
      for (const path of DAILY_JOB_PATHS) {
        expect((await callApi(token, 'POST', path)).status, path).toBe(403);
      }
    }
    expect(github.asked).toEqual([]);
  }, 60_000);

  it('security: a wrong, empty or revoked bearer never gets the operator path', async () => {
    const lastCharacter = jobKey.at(-1) === 'A' ? 'B' : 'A';
    const sameLength = jobKey.slice(0, -1) + lastCharacter;
    for (const token of [sameLength, `${jobKey}x`, jobKey.slice(0, -1), jobKey.toLowerCase(), '', `ar_${newId()}`]) {
      for (const path of DAILY_JOB_PATHS) {
        expect((await callApi(token, 'POST', path)).status, `${path} ${token.length}`).toBe(401);
      }
    }
    // Revoking the job's key stops it everywhere, though the server still holds its value.
    await revokeApiKey(t.db, home, jobKeyId);
    for (const path of DAILY_JOB_PATHS) {
      expect((await callApi(jobKey, 'POST', path)).status, path).toBe(401);
    }
    expect(github.asked).toEqual([]);
  }, 60_000);

  it('security: with APP_REGISTER_API_KEY unset or empty on the server, the job\'s key does its own workspace\'s work only', async () => {
    for (const value of [undefined, '']) {
      vi.stubEnv(ENV.apiKey, value);
      github.asked.length = 0;
      const sync = await callApi(jobKey, 'POST', '/api/sources/sync');
      expect(sync.status).toBe(200);
      expect(sync.body).toEqual({sync: {synced: 1, failed: 0}, azure: null, entra: null});
      expect(github.asked).not.toContain('/repos/octo-org/client-portal');
    }
    // And an empty bearer against an empty server value is still refused.
    expect((await callApi('', 'POST', '/api/sources/sync')).status).toBe(401);
  }, 60_000);

  it('the job\'s key on any other route acts on the default workspace only, as before', async () => {
    const apps = (await callApi(jobKey, 'GET', '/api/apps')).body.apps as {name: string}[];
    expect(apps.map((app) => app.name)).toEqual(['Northwind Portal']);
    const azure = await callApi(jobKey, 'POST', '/api/sources/azure/sync');
    expect(azure.body).not.toHaveProperty('workspaces');
  }, 60_000);
});
