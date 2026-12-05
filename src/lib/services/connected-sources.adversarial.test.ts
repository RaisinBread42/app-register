import {randomBytes} from 'node:crypto';
import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, AZURE_LINK, AZURE_RESOURCE_KIND, CONNECTED_SOURCE_KIND, GITHUB_API_URL, SOURCE_PROVIDER, SOURCE_SYNC_STATUS} from '@/lib/constants';
import {newId} from '@/lib/db/ids';
import {appRepositories, azureConnections, azureResources, deployReports, entraApps, entraConnections, userSessions} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {callApi} from '@/lib/api/test/client';
import {createApiKey} from './api-keys';
import {archiveApp, createApp, unarchiveApp} from './apps';
import {connectAzure, syncAzure} from './azure-sync';
import {listConnectedSources} from './connected-sources';
import {createPerson} from './people';
import {addCredential, linkRepository, revokeCredential, rotateCredential, syncRepository} from './source-sync';
import {createFirstAdmin} from './users';
import {createWorkspace} from './workspaces';
import {fakeAzure, FAKE_CLIENT, FAKE_SECRET, FAKE_TENANT, siteRow} from './test/fake-azure';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/**
 * [88] Adversarial: Settings › Sources and syncing's read model (PGlite). Status truth, apps fed, the next run and
 * workspace isolation. Fictional people, apps, tenants and tokens only; no outside calls.
 */

const SETUP = 'the-old-shared-ui-password';
const ACTOR = {name: 'Morgan Admin', keyId: null};
const NOW = new Date('2026-12-05T10:00:00Z');
const TONIGHT = new Date('2026-12-05T05:17:00Z');
const OTHER_TENANT = '99999999-aaaa-4bbb-8ccc-dddddddddddd';
const SEALED = {secretCiphertext: 'sealed', secretIv: 'iv', secretTag: 'tag', secretHint: 'WXYZ'};

/** A fake GitHub that answers for one repository with a package.json. */
function fakeGitHub(repository: string): typeof fetch {
  return (async (input: string | URL) => {
    const url = String(input).replace(GITHUB_API_URL, '');
    if (url === `/repos/${repository}`) return Response.json({default_branch: 'main', pushed_at: '2026-12-04T10:00:00Z', archived: false});
    if (url === `/repos/${repository}/contents/package.json?ref=main`) return new Response(JSON.stringify({dependencies: {express: '4.21.2'}}));
    return new Response('{"message":"Not Found"}', {status: 404});
  }) as typeof fetch;
}

describe('[88] adversarial: connected sources', () => {
  let workspaceId: string;
  let userId: string;
  let ownerId: string;

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    t = await createTestDb();
    const first = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: 'a long enough password'}, SETUP);
    workspaceId = first.workspaceId;
    userId = first.userId;
    ownerId = (await createPerson(t.db, workspaceId, {name: 'Avery Owner', email: 'avery@example.test'})).id;
  });

  afterEach(() => vi.unstubAllEnvs());

  const app = async (name: string, ws = workspaceId, owner = ownerId) => (await createApp(t.db, ws, {name, kind: APP_KIND.inHouse, ownerId: owner})).id;
  const token = (label: string, ws = workspaceId) => addCredential(t.db, ws, {provider: SOURCE_PROVIDER.github, label, token: `fictional_token_0123456789_${label.replace(/\W/g, '')}`}, ACTOR);
  const link = (appId: string, credentialId: string, name: string, ws = workspaceId) =>
    linkRepository(t.db, ws, appId, {provider: SOURCE_PROVIDER.github, owner: 'octo-org', name, credentialId});

  it('ADV88-01 a source whose "Next run" / "Tries again" names the daily job is tried by that job: a second workspace is not', async () => {
    // The daily job (infra/main.bicep) posts to /api/sources/sync with ONE full-access key, APP_REGISTER_API_KEY (docs/environments.md).
    const jobKey = (await createApiKey(t.db, workspaceId, 'Jobs')).key;
    // Any signed-in person can create another workspace (a client's), which starts on the free plan.
    const client = (await createWorkspace(t.db, userId, 'Harbour Client')).id;
    const clientOwner = (await createPerson(t.db, client, {name: 'Riley Owner', email: 'riley@example.test'})).id;
    const portal = await app('Client Portal', client, clientOwner);
    const github = await token('Client read-only token', client);
    await link(portal, github.id, 'client-portal', client);
    const failedAt = new Date('2026-12-05T05:18:00Z');
    await t.db.update(appRepositories).set({syncError: 'Repository not found, or the token cannot read it', updatedAt: failedAt}).where(eq(appRepositories.appId, portal));

    const [before] = await listConnectedSources(t.db, client, NOW);
    expect(before).toMatchObject({kind: CONNECTED_SOURCE_KIND.github, status: SOURCE_SYNC_STATUS.failing});
    // The page says "Tries again tomorrow, 05:17 UTC".
    expect(before.nextRunAt).not.toBeNull();

    // That run comes: the daily job's sync call, exactly as the bicep makes it.
    expect((await callApi(jobKey, 'POST', '/api/sources/sync')).status).toBe(200);

    const [repository] = await t.db.select().from(appRepositories).where(eq(appRepositories.appId, portal));
    const wasTried = repository.updatedAt.getTime() > failedAt.getTime();
    // Contract (connected-sources.ts): nextRunAt is "The daily job's next run"; nextRunLine: "a failing source is tried again then".
    expect({claimsNextRun: before.nextRunAt !== null, wasTried}).not.toEqual({claimsNextRun: true, wasTried: false});
  }, 60_000);

  it('ADV88-02 a token whose secret was replaced after its last good read is not shown as up to date (Azure and Entra ID say "not read yet")', async () => {
    const portal = await app('Northwind Portal');
    const github = await token('Read-only portal token');
    await link(portal, github.id, 'portal');
    expect((await syncRepository(t.db, workspaceId, portal, fakeGitHub('octo-org/portal'), TONIGHT)).isOk).toBe(true);
    expect((await listConnectedSources(t.db, workspaceId, NOW))[0]).toMatchObject({kind: CONNECTED_SOURCE_KIND.github, status: SOURCE_SYNC_STATUS.upToDate});

    // The Admin pastes a new token (a typo, a token with no access: nothing checks it until the next read).
    await rotateCredential(t.db, workspaceId, github.id, {token: 'fictional_token_9876543210_REPLACED'}, ACTOR);
    // Decision 1: "not read yet after a secret is replaced until a read works" (written for Azure and Entra ID).
    expect((await listConnectedSources(t.db, workspaceId, NOW))[0].status).not.toBe(SOURCE_SYNC_STATUS.upToDate);
  }, 60_000);

  it('ADV88-03 a token with a repository never read yet is not "up to date" for every application it claims to feed', async () => {
    const portal = await app('Northwind Portal');
    const bookings = await app('Harbour Bookings');
    const github = await token('Read-only portal token');
    await link(portal, github.id, 'portal');
    await link(bookings, github.id, 'bookings');
    await syncRepository(t.db, workspaceId, portal, fakeGitHub('octo-org/portal'), TONIGHT);

    const [source] = await listConnectedSources(t.db, workspaceId, NOW);
    // Harbour Bookings' repository has never been read; the row says "Up to date · Feeds 2 applications".
    expect({status: source.status, appsFed: source.appsFed}).not.toEqual({status: SOURCE_SYNC_STATUS.upToDate, appsFed: 2});
  }, 60_000);

  it('ADV88-04 Azure moved to another tenant does not count the old tenant\'s resources as applications it feeds', async () => {
    const portal = await app('Northwind Portal');
    await connectAzure(t.db, workspaceId, {tenantId: FAKE_TENANT, clientId: FAKE_CLIENT, clientSecret: FAKE_SECRET}, ACTOR);
    await t.db.insert(azureResources).values({
      id: newId(),
      workspaceId,
      resourceId: '/subscriptions/bbbbbbbb-cccc-4ddd-8eee-ffffffffffff/resourcegroups/rg-old/providers/microsoft.web/sites/portal-web',
      kind: AZURE_RESOURCE_KIND.appService,
      name: 'portal-web',
      resourceGroup: 'rg-old',
      subscriptionId: 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff',
      appId: portal,
      linkedBy: AZURE_LINK.tag,
      firstSeenAt: TONIGHT,
      lastSeenAt: TONIGHT,
    });
    // The Admin connects a different tenant; its first read works and finds nothing for Northwind Portal.
    await connectAzure(t.db, workspaceId, {tenantId: OTHER_TENANT, clientId: FAKE_CLIENT, clientSecret: FAKE_SECRET}, ACTOR);
    expect(await syncAzure(t.db, workspaceId, fakeAzure({resources: [siteRow('unrelated-site')]}).send, NOW)).toMatchObject({isOk: true});

    const azure = (await listConnectedSources(t.db, workspaceId, NOW)).find((source) => source.kind === CONNECTED_SOURCE_KIND.azure)!;
    expect(azure).toMatchObject({scope: OTHER_TENANT, status: SOURCE_SYNC_STATUS.upToDate});
    expect(azure.appsFed).toBe(0);
  }, 60_000);

  it('ADV88-05 an application whose repository can no longer be read because its token was revoked shows a failing source', async () => {
    const portal = await app('Northwind Portal');
    const github = await token('Read-only portal token');
    await link(portal, github.id, 'portal');
    await syncRepository(t.db, workspaceId, portal, fakeGitHub('octo-org/portal'), TONIGHT);
    await revokeCredential(t.db, workspaceId, github.id, ACTOR);
    expect((await syncRepository(t.db, workspaceId, portal, fakeGitHub('octo-org/portal'), NOW)).isOk).toBe(false);

    // "Never fail open": the nightly read of Northwind Portal fails every day, yet the page has nothing failing.
    const sources = await listConnectedSources(t.db, workspaceId, NOW);
    expect(sources.some((source) => source.status === SOURCE_SYNC_STATUS.failing)).toBe(true);
  }, 60_000);

  it('ADV88-06 deploy reports that stopped a year ago are not "Receiving" (up to date)', async () => {
    const portal = await app('Northwind Portal');
    await t.db.insert(deployReports).values({id: newId(), workspaceId, appId: portal, buildId: 'build-1', environment: 'production', commitSha: 'a1b2c3d', packageCount: 3, receivedAt: new Date('2025-11-01T09:00:00Z')});
    const reports = (await listConnectedSources(t.db, workspaceId, NOW)).find((source) => source.kind === CONNECTED_SOURCE_KIND.deployReports)!;
    expect(reports.status).not.toBe(SOURCE_SYNC_STATUS.upToDate);
  }, 60_000);

  it('ADV88-07 the API contract: not_read_yet is "it has never answered", so it never comes with a last answer', async () => {
    await t.db.insert(azureConnections).values({id: newId(), workspaceId, tenantId: FAKE_TENANT, clientId: FAKE_CLIENT, ...SEALED, lastAttemptAt: TONIGHT, lastSuccessAt: TONIGHT});
    await connectAzure(t.db, workspaceId, {tenantId: FAKE_TENANT, clientId: FAKE_CLIENT, clientSecret: FAKE_SECRET}, ACTOR);
    await t.db.insert(userSessions).values({id: newId(), workspaceId, userId, tokenHash: newId(), agentName: 'Claude Code', createdAt: new Date('2026-12-04T09:00:00Z'), expiresAt: new Date('2026-12-04T10:00:00Z')});
    const notReadYet = (await listConnectedSources(t.db, workspaceId, NOW)).filter((source) => source.status === SOURCE_SYNC_STATUS.notReadYet);
    expect(notReadYet.filter((source) => source.lastSyncAt !== null).map((source) => source.kind)).toEqual([]);
  }, 60_000);

  it('ADV88-09 an application read while archived and then unarchived does not make its token "failing" with "Replace token" as the fix', async () => {
    const portal = await app('Northwind Portal');
    const github = await token('Read-only portal token');
    await link(portal, github.id, 'portal');
    await syncRepository(t.db, workspaceId, portal, fakeGitHub('octo-org/portal'), TONIGHT);
    await archiveApp(t.db, workspaceId, portal);
    // A script asks for a read while it is archived: the row stores "The application is archived: unarchive it ...".
    expect((await syncRepository(t.db, workspaceId, portal, fakeGitHub('octo-org/portal'), NOW)).isOk).toBe(false);
    await unarchiveApp(t.db, workspaceId, portal);

    const [source] = await listConnectedSources(t.db, workspaceId, NOW);
    // The token answered its last real read; nothing is wrong with it.
    expect({status: source.status, error: source.error}).toEqual({status: SOURCE_SYNC_STATUS.upToDate, error: null});
  }, 60_000);

  it('ADV88-08 holds: another workspace, archived apps, duplicates and revoked tokens never reach the list or its counts', async () => {
    const portal = await app('Northwind Portal');
    const old = await app('Old Intranet');
    const github = await token('Read-only portal token');
    await link(portal, github.id, 'portal');
    await link(old, github.id, 'intranet');
    await syncRepository(t.db, workspaceId, portal, fakeGitHub('octo-org/portal'), TONIGHT);
    await archiveApp(t.db, workspaceId, old);
    const revoked = await token('Old token');
    await revokeCredential(t.db, workspaceId, revoked.id, ACTOR);
    await t.db.insert(entraConnections).values({id: newId(), workspaceId, tenantId: FAKE_TENANT, clientId: FAKE_CLIENT, ...SEALED, lastAttemptAt: TONIGHT, lastSuccessAt: TONIGHT});
    await t.db.insert(entraApps).values([
      {id: newId(), workspaceId, entraAppId: 'aaaaaaaa-0000-4000-8000-000000000001', name: 'Figma', appId: portal, firstSeenAt: TONIGHT, lastSeenAt: TONIGHT},
      {id: newId(), workspaceId, entraAppId: 'aaaaaaaa-0000-4000-8000-000000000002', name: 'Figma (EU)', appId: portal, firstSeenAt: TONIGHT, lastSeenAt: TONIGHT},
      {id: newId(), workspaceId, entraAppId: 'aaaaaaaa-0000-4000-8000-000000000003', name: 'Old wiki', appId: old, firstSeenAt: TONIGHT, lastSeenAt: TONIGHT},
    ]);
    await t.db.insert(deployReports).values([
      {id: newId(), workspaceId, appId: portal, buildId: 'b1', environment: 'production', commitSha: 'a1b2c3d', packageCount: 1, receivedAt: TONIGHT},
      {id: newId(), workspaceId, appId: portal, buildId: 'b2', environment: 'production', commitSha: 'a1b2c3e', packageCount: 1, receivedAt: NOW},
      {id: newId(), workspaceId, appId: old, buildId: 'b3', environment: 'production', commitSha: 'a1b2c3f', packageCount: 1, receivedAt: NOW},
    ]);

    // A second workspace with its own failing token, Azure, Entra ID, reports and an assistant.
    const client = (await createWorkspace(t.db, userId, 'Harbour Client')).id;
    const clientOwner = (await createPerson(t.db, client, {name: 'Riley Owner', email: 'riley@example.test'})).id;
    const clientApp = await app('Client Portal', client, clientOwner);
    const clientToken = await token('Client token', client);
    await link(clientApp, clientToken.id, 'client-portal', client);
    await t.db.update(appRepositories).set({syncError: 'Repository not found, or the token cannot read it'}).where(eq(appRepositories.appId, clientApp));
    await t.db.insert(azureConnections).values({id: newId(), workspaceId: client, tenantId: OTHER_TENANT, clientId: FAKE_CLIENT, ...SEALED, lastAttemptAt: TONIGHT, lastError: 'Client tenant refused'});
    await t.db.insert(deployReports).values({id: newId(), workspaceId: client, appId: clientApp, buildId: 'c1', environment: 'production', commitSha: 'c0ffee1', packageCount: 1, receivedAt: NOW});
    await t.db.insert(userSessions).values({id: newId(), workspaceId: client, userId, tokenHash: newId(), agentName: 'Claude Code', expiresAt: new Date(NOW.getTime() + 3_600_000)});

    const sources = await listConnectedSources(t.db, workspaceId, NOW);
    expect(sources.map(({kind, scope, status, appsFed, connectedNow}) => ({kind, scope, status, appsFed, connectedNow}))).toEqual([
      {kind: CONNECTED_SOURCE_KIND.github, scope: 'Read-only portal token', status: SOURCE_SYNC_STATUS.upToDate, appsFed: 1, connectedNow: null},
      {kind: CONNECTED_SOURCE_KIND.entra, scope: FAKE_TENANT, status: SOURCE_SYNC_STATUS.upToDate, appsFed: 1, connectedNow: null},
      {kind: CONNECTED_SOURCE_KIND.deployReports, scope: null, status: SOURCE_SYNC_STATUS.upToDate, appsFed: 1, connectedNow: null},
      {kind: CONNECTED_SOURCE_KIND.mcp, scope: null, status: SOURCE_SYNC_STATUS.notReadYet, appsFed: null, connectedNow: 0},
    ]);
  }, 60_000);
});
