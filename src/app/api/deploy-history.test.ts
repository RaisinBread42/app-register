import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {API_KEY_PURPOSE, API_KEY_SCOPE, APP_KIND, APPLICATIONS_REGISTER_SCOPES, DEPLOY_HISTORY_PAGE_DEFAULT, MEMBER_ROLE} from '@/lib/constants';
import {callApi as callApiOnce, type RequestOptions} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {workspaces} from '@/lib/db/schema';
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

/** [128] The deploy history through the route (PGlite), against the OpenAPI spec. Fictional data only. */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const callApi = (token: string, method: string, url: string, options: RequestOptions = {}) =>
  callApiOnce(token, method, url, {...options, idempotencyKey: options.idempotencyKey ?? (method === 'POST' ? newId() : undefined)});
const npm = (name: string, version: string) => ({ecosystem: 'npm', name, version});

describe('[128] GET /api/apps/:id/deploy-reports and /last-deployed', () => {
  let admin: string;
  let deployKey: string;
  let workspaceId: string;
  let appId: string;

  beforeEach(async () => {
    t = await createTestDb();
    vi.stubGlobal('fetch', fakeRegistry({latest: {}}).fetch);
    workspaceId = (await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP)).workspaceId;
    admin = (await signIn(t.db, {email: 'morgan@example.test', password: PASSWORD})).token;
    const owner = (await callApi(admin, 'POST', '/api/people', {body: {name: 'Avery Owner', email: 'avery.owner@example.test'}})).body.person;
    appId = (await callApi(admin, 'POST', '/api/apps', {body: {name: 'Harbour Bookings', kind: APP_KIND.inHouse, ownerId: owner.id}})).body.app.id;
    deployKey = (await callApi(admin, 'POST', '/api/api-keys', {body: {name: 'Bookings pipeline', purpose: API_KEY_PURPOSE.deploys, appId}})).body.apiKey.key;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("AC4: the read API answers the app's reports newest first, 20 a page (at most 100) with a cursor for older ones, each with its counts and facts (another environment's with what it runs differently from production instead), and Last deployed apart; both need the apps:read scope, and another workspace's app is a 404", async () => {
    const post = (buildId: string, environment: string, packages: unknown[]) =>
      callApi(deployKey, 'POST', `/api/apps/${appId}/deploy-reports`, {body: {buildId, environment, commit: '9f2c4e1a7b3d5e6f', packages}, idempotencyKey: null});
    expect((await post('100', 'production', [npm('express', '4.21.2'), npm('moment', '2.29.4')])).status).toBe(201);
    for (let build = 101; build <= 121; build += 1) {
      expect((await post(String(build), 'uat', [npm('express', '5.0.0')])).status).toBe(201);
    }
    const url = `/api/apps/${appId}/deploy-reports`;

    const first = await callApi(admin, 'GET', url);
    expect(first.status).toBe(200);
    expect(first.body.reports).toHaveLength(DEPLOY_HISTORY_PAGE_DEFAULT);
    // A uat deploy changes nothing ([85]): zero counts, no facts, and what it runs differently from production apart.
    expect(first.body.reports[0]).toMatchObject({appId, environment: 'uat', commit: '9f2c4e1a7b3d5e6f', changes: {added: 0, removed: 0, changed: 0, noticesResolved: 0}, facts: []});
    expect(first.body.reports[0].differencesFromProduction).toMatchObject({
      count: 2,
      packages: [
        {name: 'express', version: '5.0.0', productionVersion: '4.21.2'},
        {name: 'moment', version: null, productionVersion: '2.29.4'},
      ],
    });
    const lastDeployedUrl = `/api/apps/${appId}/last-deployed`;
    const last = await callApi(admin, 'GET', lastDeployedUrl);
    expect(last.status).toBe(200);
    expect(last.body.lastDeployed.map((row: {environment: string}) => row.environment)).toEqual(['production', 'uat']);
    expect(last.body.moreEnvironments).toBe(0);

    const older = await callApi(admin, 'GET', `${url}?before=${first.body.nextCursor}`);
    expect(older.body.nextCursor).toBeNull();
    const all = [...first.body.reports, ...older.body.reports] as {buildId: string; receivedAt: string}[];
    expect(new Set(all.map((row) => row.buildId)).size).toBe(22);
    expect(all.at(-1)).toMatchObject({buildId: '100', changes: {added: 2, removed: 0, changed: 0, noticesResolved: 0}, differencesFromProduction: {count: 0, packages: []}});
    expect(all.map((row) => row.receivedAt)).toEqual(all.map((row) => row.receivedAt).sort().reverse());
    expect((await callApi(admin, 'GET', `${url}?limit=100`)).body.reports).toHaveLength(22);
    expect((await callApi(admin, 'GET', `${url}?limit=101`)).status).toBe(400);

    // The apps:read scope: a key for the register reads it; a deploy key, or a key for dependencies only, does not.
    const registerKey = (await createApiKey(t.db, workspaceId, 'Register script', {scopes: APPLICATIONS_REGISTER_SCOPES})).key;
    const dependenciesOnly = (await createApiKey(t.db, workspaceId, 'Dependencies script', {scopes: [API_KEY_SCOPE.dependenciesRead]})).key;
    for (const route of [url, lastDeployedUrl]) {
      expect((await callApi(registerKey, 'GET', route)).status).toBe(200);
      expect((await callApi(deployKey, 'GET', route)).status).toBe(403);
      expect((await callApi(dependenciesOnly, 'GET', route)).status).toBe(403);
    }

    // Another workspace's admin cannot tell the app exists.
    const otherWorkspace = newId();
    await t.db.insert(workspaces).values({id: otherWorkspace, name: 'Fabrikam', slug: 'fabrikam'});
    await addUser(t.db, otherWorkspace, {name: 'Quinn Admin', email: 'quinn@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    const otherAdmin = (await signIn(t.db, {email: 'quinn@example.test', password: PASSWORD})).token;
    expect((await callApi(otherAdmin, 'GET', url)).status).toBe(404);
    expect((await callApi(otherAdmin, 'GET', `${url}?before=${first.body.nextCursor}`)).status).toBe(404);
    expect((await callApi(otherAdmin, 'GET', lastDeployedUrl)).status).toBe(404);
  }, 120_000);
});
