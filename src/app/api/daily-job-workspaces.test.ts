import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  APP_KIND,
  APPLICATIONS_REGISTER_SCOPES,
  DAILY_JOB_CALL_DEADLINE_MS,
  DAILY_JOB_NOT_REACHED,
  DAILY_JOB_SCOPE,
  DEPLOY_REPORT_SCOPES,
  ENV,
  GITHUB_API_URL,
  MEMBER_ROLE,
  NPM_REGISTRY_URL,
  OSV_API_URL,
  PLAN,
  SOURCE_NOT_READ,
  SOURCE_PROVIDER,
} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {createApiKey, revokeApiKey} from '@/lib/services/api-keys';
import {createApp} from '@/lib/services/apps';
import {createPerson} from '@/lib/services/people';
import {setWorkspacePlan} from '@/lib/services/plans';
import {signIn} from '@/lib/services/sessions';
import {addCredential, linkRepository} from '@/lib/services/source-sync';
import {addUser, createFirstAdmin} from '@/lib/services/users';
import {createWorkspace} from '@/lib/services/workspaces';

let t: TestDb;
/** AC3: workspaces whose health refresh throws, as a database error or an unexpected answer would. */
const failing = vi.hoisted(() => new Set<string>());
/** [110] Workspaces whose health refresh, once done, leaves the clock (Date only, faked) `jumpMs` later. */
const slow = vi.hoisted(() => ({ids: new Set<string>(), jumpMs: 0}));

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
      const refreshed = await actual.refreshWorkspaceHealth(...args);
      if (slow.ids.has(args[1])) {
        vi.setSystemTime(Date.now() + slow.jumpMs);
      }
      return refreshed;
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
const HOSTING = {provider: 'Vercel', service: 'Hosting', runtime: 'Node.js', runtimeVersion: '24'};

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

type WorkspaceRun = {workspaceId: string; isOk: boolean; answer?: Record<string, unknown>; status?: number; error?: string; message?: string};
const byWorkspace = (body: {workspaces: WorkspaceRun[]}) => Object.fromEntries(body.workspaces.map(({workspaceId, ...run}) => [workspaceId, run]));

describe('[110] the nightly job reads every workspace', () => {
  let home: string;
  let client: string;
  let jobKey: string;
  let jobKeyId: string;
  let blakeSession: string;
  let github: ReturnType<typeof fakeGitHub>;
  let averyId: string;
  let portalId: string;
  let homeCredentialId: string;
  let rileyId: string;
  let clientPortalId: string;
  let clientCredentialId: string;
  let morganId: string;

  /** [110] The injected clock: Date only is faked, and it jumps to the call's deadline as GitHub answers `path`. */
  function reachDeadlineAfter(path: string) {
    vi.useFakeTimers({toFake: ['Date']});
    const answer = github.send;
    vi.stubGlobal('fetch', (async (input: string | URL, init?: RequestInit) => {
      const response = await answer(input, init);
      if (String(input).endsWith(path)) {
        vi.setSystemTime(Date.now() + DAILY_JOB_CALL_DEADLINE_MS);
      }
      return response;
    }) as typeof fetch);
  }

  beforeEach(async () => {
    vi.stubEnv(ENV.credentialsKey, randomBytes(32).toString('base64'));
    github = fakeGitHub();
    vi.stubGlobal('fetch', github.send);
    t = await createTestDb();
    const first = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP);
    home = first.workspaceId;
    morganId = first.userId;
    // As on UAT: `npm run api-key:create -- "Jobs"` made the key for the default workspace, and the server holds the same value.
    ({key: jobKey, id: jobKeyId} = await createApiKey(t.db, home, 'Jobs'));
    vi.stubEnv(ENV.apiKey, jobKey);

    averyId = (await createPerson(t.db, home, {name: 'Avery Owner', email: 'avery@example.test'})).id;
    portalId = (await createApp(t.db, home, {name: 'Northwind Portal', kind: APP_KIND.inHouse, ownerId: averyId})).id;
    homeCredentialId = (await addCredential(t.db, home, {provider: SOURCE_PROVIDER.github, label: 'Northwind read-only', token: 'fictional_token_0123456789_northwind'}, SYSTEM_ACTOR)).id;
    await linkRepository(t.db, home, portalId, {provider: SOURCE_PROVIDER.github, owner: 'octo-org', name: 'portal', credentialId: homeCredentialId});

    // A client's workspace, made in the app (a free sign-up), with its own Admin and a repository its token cannot read.
    client = (await createWorkspace(t.db, first.userId, 'Harbour Client')).id;
    await addUser(t.db, client, {name: 'Blake Admin', email: 'blake@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    blakeSession = (await signIn(t.db, {email: 'blake@example.test', password: PASSWORD})).token;
    rileyId = (await createPerson(t.db, client, {name: 'Riley Owner', email: 'riley@example.test'})).id;
    const clientPortal = await createApp(t.db, client, {name: 'Client Portal', kind: APP_KIND.inHouse, ownerId: rileyId});
    clientPortalId = clientPortal.id;
    clientCredentialId = (await addCredential(t.db, client, {provider: SOURCE_PROVIDER.github, label: 'Client read-only', token: 'fictional_token_0123456789_harbour'}, SYSTEM_ACTOR)).id;
    await linkRepository(t.db, client, clientPortal.id, {provider: SOURCE_PROVIDER.github, owner: 'octo-org', name: 'client-portal', credentialId: clientCredentialId});
    github.asked.length = 0;
  });

  afterEach(() => {
    failing.clear();
    slow.ids.clear();
    vi.useRealTimers();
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
      [home]: {isOk: true, answer: {sync: {synced: 1, failed: 0, notRead: 0}, azure: null, entra: null}},
      [client]: {isOk: true, answer: {sync: {synced: 0, failed: 1, notRead: 0}, azure: null, entra: null}},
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

  it('AC3: one workspace failing never stops the others, and the call then answers 500 naming it by id, with what its own call would answer', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    // The first workspace in the run fails: the client's, after it, still runs.
    failing.add(home);
    const refresh = await callApi(jobKey, 'POST', '/api/monitoring/refresh');
    expect(refresh.status).toBe(500);
    const runs = byWorkspace(refresh.body);
    // An unexpected error: the workspace's own call answers 500 "Internal error", never the message quoting an email.
    expect(runs[home]).toEqual({isOk: false, status: 500, error: 'Error', message: 'Internal error'});
    expect(runs[client]).toMatchObject({isOk: true, answer: {refresh: {dependencies: expect.any(Object), hosting: expect.any(Object)}}});
    // Logged by workspace id, error name and code only: the message, which quotes an email, never.
    expect(logged).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({workspaceId: home, name: 'Error'}));
    expect(JSON.stringify([refresh.body, logged.mock.calls])).not.toContain('riley@example.test');
    // The job's other calls are not held back by it.
    expect((await callApi(jobKey, 'POST', '/api/notice-alerts/send')).status).toBe(200);

    // A cause the workspace's own call names (400: no from-address to send with) reaches the job's log as that call
    // gives it, and still counts as a failure.
    const homeKey = (await createApiKey(t.db, home, 'Northwind scripts')).key;
    await callApi(homeKey, 'POST', '/api/notice-alerts/dry-run');
    expect((await callApi(homeKey, 'PATCH', '/api/settings/notifications', {body: {isSendingEnabled: true}})).status).toBe(200);
    vi.stubEnv(ENV.emailFrom, '');
    const alone = await callApi(homeKey, 'POST', '/api/notice-alerts/send');
    expect(alone.status).toBe(400);
    expect(alone.body.error).toContain(ENV.emailFrom);
    const send = await callApi(jobKey, 'POST', '/api/notice-alerts/send');
    expect(send.status).toBe(500);
    expect(byWorkspace(send.body)[home]).toEqual({isOk: false, status: 400, error: 'ValidationError', message: alone.body.error});
    expect(byWorkspace(send.body)[client]).toMatchObject({isOk: true});
  }, 60_000);

  it('[110] past the call\'s deadline no further workspace is started: each one left is NotReached (503), the call answers 500, and the retry starts with it', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    // The clock reaches the deadline as GitHub answers the default workspace's last read; the client's comes after it.
    reachDeadlineAfter('/repos/octo-org/portal/contents/package.json?ref=main');
    const sync = await callApi(jobKey, 'POST', '/api/sources/sync');
    expect(sync.status).toBe(500);
    expect(byWorkspace(sync.body)).toEqual({
      [home]: {isOk: true, answer: {sync: {synced: 1, failed: 0, notRead: 0}, azure: null, entra: null}},
      [client]: {isOk: false, status: 503, error: DAILY_JOB_NOT_REACHED, message: expect.any(String)},
    });
    expect(github.asked).not.toContain('/repos/octo-org/client-portal');
    expect(logged).toHaveBeenCalledWith(expect.any(String), {notReached: 1});
    // The job's retry (replicaRetryLimit: 1) takes the least recently read workspace first: the client's, never read.
    const retry = await callApi(jobKey, 'POST', '/api/sources/sync');
    expect(retry.status).toBe(200);
    expect(retry.body.workspaces.map((run: WorkspaceRun) => [run.workspaceId, run.isOk])).toEqual([
      [client, true],
      [home, true],
    ]);
  }, 60_000);

  it('[110] a retry continues where the deadline stopped: the health refresh takes the least recently checked workspace first', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // One hosting row each, checked as it is added: the default workspace's first, so it is the least recently checked.
    for (const [workspaceId, appId] of [
      [home, portalId],
      [client, clientPortalId],
    ]) {
      const key = (await createApiKey(t.db, workspaceId, 'Hosting scripts')).key;
      expect((await callApi(key, 'POST', `/api/apps/${appId}/hosting`, {body: HOSTING})).status).toBe(201);
    }
    vi.useFakeTimers({toFake: ['Date']});
    // The default workspace's refresh takes the whole call.
    slow.ids.add(home);
    slow.jumpMs = DAILY_JOB_CALL_DEADLINE_MS;
    const order = (body: {workspaces: WorkspaceRun[]}) => body.workspaces.map((run) => [run.workspaceId, run.isOk]);
    const first = await callApi(jobKey, 'POST', '/api/monitoring/refresh');
    expect(first.status).toBe(500);
    expect(order(first.body)).toEqual([
      [home, true],
      [client, false],
    ]);
    // The retry reaches the client's workspace first, and still finishes the default one after it.
    const retry = await callApi(jobKey, 'POST', '/api/monitoring/refresh');
    expect(retry.status).toBe(200);
    expect(order(retry.body)).toEqual([
      [client, true],
      [home, true],
    ]);
  }, 60_000);

  it('[110] work the deadline skipped never looks done: the health refresh says what it did not check, and the job reads that workspace as NotReached', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const clientKey = (await createApiKey(t.db, client, 'Client scripts')).key;
    const api = (method: string, url: string, body?: unknown) => callApi(clientKey, method, url, {body});
    const bookings = await createApp(t.db, client, {name: 'Client Bookings', kind: APP_KIND.inHouse, ownerId: rileyId});
    for (const [appId, name] of [
      [clientPortalId, 'quill-forms'],
      [bookings.id, 'harbour-forms'],
    ]) {
      expect((await api('POST', `/api/apps/${appId}/dependencies`, {name, currentVersion: '3.9.0'})).status).toBe(201);
    }
    expect((await api('POST', `/api/apps/${clientPortalId}/hosting`, HOSTING)).status).toBe(201);
    const checkedAt = async () => (await api('GET', `/api/apps/${clientPortalId}/hosting`)).body.hosting[0].healthCheckedAt;
    const before = await checkedAt();
    vi.useFakeTimers({toFake: ['Date']});
    /** The clock reaches the deadline as npm is asked about the first package: the other app and the hosting check never start. */
    const reachDeadlineAtNpm = () => {
      let isReached = false;
      vi.stubGlobal('fetch', (async (input: string | URL, init?: RequestInit) => {
        if (String(input).startsWith(NPM_REGISTRY_URL) && !isReached) {
          isReached = true;
          vi.setSystemTime(Date.now() + DAILY_JOB_CALL_DEADLINE_MS);
        }
        return github.send(input, init);
      }) as typeof fetch);
    };
    reachDeadlineAtNpm();
    const job = await callApi(jobKey, 'POST', '/api/monitoring/refresh');
    expect(job.status).toBe(500);
    expect(byWorkspace(job.body)[client]).toEqual({isOk: false, status: 503, error: DAILY_JOB_NOT_REACHED, message: expect.stringContaining('refresh.hosting')});
    expect(byWorkspace(job.body)[client].message).toContain('refresh.dependencies (1)');
    expect(await checkedAt(), 'the hosting row was never checked').toBe(before);
    // A workspace's own call still answers 200, and shows what it did not check.
    reachDeadlineAtNpm();
    const own = await api('POST', '/api/monitoring/refresh');
    expect(own.status).toBe(200);
    expect(own.body.refresh).toMatchObject({dependencies: {notRead: 1}, hosting: SOURCE_NOT_READ});
  }, 60_000);

  it('[110] inside a workspace, a read that would start after the deadline does not start, and the reads before it are kept', async () => {
    const homeKey = (await createApiKey(t.db, home, 'Northwind scripts')).key;
    const api = await createApp(t.db, home, {name: 'Northwind API', kind: APP_KIND.inHouse, ownerId: averyId});
    await linkRepository(t.db, home, api.id, {provider: SOURCE_PROVIDER.github, owner: 'octo-org', name: 'portal-api', credentialId: homeCredentialId});
    github.asked.length = 0;
    reachDeadlineAfter('/repos/octo-org/portal/contents/package.json?ref=main');
    // A workspace's own key: its single-workspace call has the same deadline.
    const sync = await callApi(homeKey, 'POST', '/api/sources/sync');
    expect(sync.status).toBe(200);
    expect(sync.body).toEqual({sync: {synced: 1, failed: 0, notRead: 1}, azure: null, entra: null});
    expect(github.asked).not.toContain('/repos/octo-org/portal-api');
    // The read before the deadline is kept; the one after is untouched, not failed: it shows as never read.
    const repository = async (appId: string) => (await callApi(homeKey, 'GET', `/api/apps/${appId}/repository`)).body.repository;
    expect(await repository(portalId)).toMatchObject({syncedAt: expect.any(String), syncError: null});
    expect(await repository(api.id)).toMatchObject({syncedAt: null, syncError: null});
  }, 60_000);

  it('[110] a workspace too big for one call is read stalest first inside too: over three nights of a call and its retry, the default workspace and every one of its repositories are read each night', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // The client is on the paid plan with 16 more repositories, each taking 20 s of the call's 240 s: 12 fit in one call.
    await setWorkspacePlan(t.db, client, PLAN.paid, SYSTEM_ACTOR);
    const services = Array.from({length: 16}, (_, index) => `/repos/harbour-org/service-${index + 1}`);
    for (const [index, path] of services.entries()) {
      const app = await createApp(t.db, client, {name: `Harbour Service ${index + 1}`, kind: APP_KIND.inHouse, ownerId: rileyId});
      await linkRepository(t.db, client, app.id, {provider: SOURCE_PROVIDER.github, owner: 'harbour-org', name: path.split('/').pop() as string, credentialId: clientCredentialId});
    }
    vi.useFakeTimers({toFake: ['Date']});
    vi.stubGlobal('fetch', (async (input: string | URL, init?: RequestInit) => {
      if (services.includes(String(input).replace(GITHUB_API_URL, ''))) {
        vi.setSystemTime(Date.now() + 20_000);
      }
      return github.send(input, init);
    }) as typeof fetch);
    const firstNight = Date.now();
    for (let night = 0; night < 3; night++) {
      vi.setSystemTime(firstNight + night * 24 * 60 * 60 * 1000);
      github.asked.length = 0;
      // The job's call, cut short by the deadline, then its retry (replicaRetryLimit: 1).
      expect((await callApi(jobKey, 'POST', '/api/sources/sync')).status, `night ${night + 1}`).toBe(500);
      await callApi(jobKey, 'POST', '/api/sources/sync');
      expect(github.asked, `night ${night + 1}: the default workspace is read`).toContain('/repos/octo-org/portal');
      expect(services.filter((path) => !github.asked.includes(path)), `night ${night + 1}: none of the client's repositories is left`).toEqual([]);
    }
  }, 60_000);

  it('[110] a workspace with nothing to read goes last in the sources sync, and one with nothing to check goes first in the health refresh', async () => {
    const quiet = (await createWorkspace(t.db, morganId, 'Quiet Studio')).id;
    const order = (body: {workspaces: WorkspaceRun[]}) => body.workspaces.map((run) => run.workspaceId);
    // Only the client has something to check (a hosting row, checked as it is added). The others still have daily work
    // (notices, scores, snoozes) and make no outbound call, so they go first, oldest first.
    const clientKey = (await createApiKey(t.db, client, 'Client scripts')).key;
    expect((await callApi(clientKey, 'POST', `/api/apps/${clientPortalId}/hosting`, {body: HOSTING})).status).toBe(201);
    expect(order((await callApi(jobKey, 'POST', '/api/monitoring/refresh')).body)).toEqual([home, quiet, client]);
    // Both repositories were never read: oldest workspace first, and the workspace with no source last.
    expect(order((await callApi(jobKey, 'POST', '/api/sources/sync')).body)).toEqual([home, client, quiet]);
  }, 60_000);

  it('[110] past the deadline, a workspace with no hosting rows had nothing left to check: its hosting is never "notRead"', async () => {
    const homeKey = (await createApiKey(t.db, home, 'Northwind scripts')).key;
    expect((await callApi(homeKey, 'POST', `/api/apps/${portalId}/dependencies`, {body: {name: 'quill-forms', currentVersion: '3.9.0'}})).status).toBe(201);
    vi.useFakeTimers({toFake: ['Date']});
    /** The clock reaches the deadline as npm answers: the hosting check comes after it. */
    vi.stubGlobal('fetch', (async (input: string | URL, init?: RequestInit) => {
      if (String(input).startsWith(NPM_REGISTRY_URL)) {
        vi.setSystemTime(Date.now() + DAILY_JOB_CALL_DEADLINE_MS);
      }
      return github.send(input, init);
    }) as typeof fetch);
    const own = await callApi(homeKey, 'POST', '/api/monitoring/refresh');
    expect(own.status).toBe(200);
    expect(own.body.refresh.hosting).toEqual({apps: 0, hosting: 0, failedSources: [], notRead: 0});
    const job = await callApi(jobKey, 'POST', '/api/monitoring/refresh');
    expect(byWorkspace(job.body)[home]).toMatchObject({isOk: true, answer: {refresh: {hosting: {notRead: 0}}}});
  }, 60_000);

  /**
   * [110] Three nights of the health refresh, each the job's call and its retry. The default workspace has one package,
   * checked quickly. `big` gets six apps of one package each, each taking 60 s of the call's 240 s, so four fit in one
   * call; with `hasStuckPackage` also an app whose package npm never answers usably (a 503 every time). Answers, per
   * night, whether npm was asked about the default workspace's package and which workspaces were OK on either call.
   */
  async function threeNightsOfHealthChecks(big: string, {hasStuckPackage}: {hasStuckPackage: boolean}) {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const npmAsked: string[] = [];
    const clock = {isNight: false};
    vi.stubGlobal('fetch', (async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === `${OSV_API_URL}/querybatch`) {
        const {queries} = JSON.parse(String(init?.body)) as {queries: unknown[]};
        return Response.json({results: queries.map(() => ({}))});
      }
      if (!url.startsWith(NPM_REGISTRY_URL)) {
        return github.send(input, init);
      }
      npmAsked.push(url);
      if (url.includes('/harbour-legacy/')) {
        return new Response('busy', {status: 503});
      }
      if (clock.isNight && url.includes('/harbour-svc-')) {
        vi.setSystemTime(Date.now() + 60_000);
      }
      return Response.json({version: '1.2.0'});
    }) as typeof fetch);
    const homeKey = (await createApiKey(t.db, home, 'Northwind scripts')).key;
    expect((await callApi(homeKey, 'POST', `/api/apps/${portalId}/dependencies`, {body: {name: 'northwind-forms', currentVersion: '1.0.0'}})).status).toBe(201);
    const bigKey = (await createApiKey(t.db, big, 'Harbour scripts')).key;
    const robinId = (await createPerson(t.db, big, {name: 'Robin Owner', email: 'robin@example.test'})).id;
    for (const name of [...(hasStuckPackage ? ['harbour-legacy'] : []), ...[1, 2, 3, 4, 5, 6].map((n) => `harbour-svc-${n}`)]) {
      const app = await createApp(t.db, big, {name: `Harbour ${name}`, kind: APP_KIND.inHouse, ownerId: robinId});
      expect((await callApi(bigKey, 'POST', `/api/apps/${app.id}/dependencies`, {body: {name, currentVersion: '1.0.0'}})).status, name).toBe(201);
    }
    vi.useFakeTimers({toFake: ['Date']});
    clock.isNight = true;
    const firstNight = Date.now() + 24 * 60 * 60 * 1000;
    const nights: {isHomeChecked: boolean; reached: string[]}[] = [];
    for (let night = 0; night < 3; night++) {
      vi.setSystemTime(firstNight + night * 24 * 60 * 60 * 1000);
      const asked = npmAsked.length;
      const reached = new Set<string>();
      for (let attempt = 0; attempt < 2; attempt++) {
        const refresh = await callApi(jobKey, 'POST', '/api/monitoring/refresh');
        (refresh.body.workspaces as WorkspaceRun[]).filter((run) => run.isOk).forEach((run) => reached.add(run.workspaceId));
      }
      nights.push({isHomeChecked: npmAsked.slice(asked).some((url) => url.includes('/northwind-forms/')), reached: [...reached]});
    }
    return nights;
  }

  it.each([
    {with: 'with a package npm never answers usably', hasStuckPackage: true},
    {with: 'without such a package', hasStuckPackage: false},
  ])('[110] a workspace too big for one health refresh, $with, still lets the default workspace be checked every night', async ({hasStuckPackage}) => {
    const nights = await threeNightsOfHealthChecks(client, {hasStuckPackage});
    expect(nights.map((night) => night.isHomeChecked)).toEqual([true, true, true]);
  }, 60_000);

  it('[110] a workspace with nothing to check is reached by the health refresh every night, even while another workspace is too big for one call', async () => {
    // The client's workspace has an app but no package or hosting row; a newer workspace is too big for one call.
    const big = (await createWorkspace(t.db, morganId, 'Big Harbour')).id;
    const nights = await threeNightsOfHealthChecks(big, {hasStuckPackage: false});
    expect(nights.map((night) => night.reached.includes(client))).toEqual([true, true, true]);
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

  it('AC5: the template gives the app the job\'s key, and the job fails when an answer ran for one workspace only', () => {
    const bicep = readFileSync(path.join(process.cwd(), 'infra/main.bicep'), 'utf8');
    // The job sends its `ui-api-key` secret as the bearer; the app holds the same secret, in the variable it compares with.
    expect(bicep).toContain(`authorization:"Bearer "+process.env.${ENV.apiKey}`);
    expect(bicep).toContain("empty(uiApiKey) ? [] : [{name: 'ui-api-key', value: uiApiKey}]");
    expect(bicep).toContain(`empty(uiApiKey) ? [] : [{name: '${ENV.apiKey}', secretRef: 'ui-api-key'}]`);
    expect(bicep.split(`{name: '${ENV.apiKey}', secretRef: 'ui-api-key'}`), 'the app and the job').toHaveLength(3);
    // An answer without the every-workspace scope fails the run, naming the variable to check.
    expect(bicep).toContain(`if(!t.includes(\`"scope":"${DAILY_JOB_SCOPE.all}"\`)){console.error("Ran for one workspace only: ${ENV.apiKey}`);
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
      expect(sync.body).toEqual({sync: {synced: 1, failed: 0, notRead: 0}, azure: null, entra: null});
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
