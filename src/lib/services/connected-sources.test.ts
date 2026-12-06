import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, AZURE_LINK, AZURE_RESOURCE_KIND, CONNECTED_SOURCE_KIND, DAILY_JOB_UTC, GITHUB_API_URL, SOURCE_PROVIDER, SOURCE_SYNC_STATUS} from '@/lib/constants';
import {newId} from '@/lib/db/ids';
import {appRepositories, azureConnections, azureResources, deployReports, entraApps, entraConnections, userSessions} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {archiveApp, createApp, updateApp} from './apps';
import {listConnectedSources, nextDailyRun} from './connected-sources';
import {createPerson} from './people';
import {addCredential, linkRepository, revokeCredential, rotateCredential, syncRepository} from './source-sync';
import {createFirstAdmin} from './users';

/**
 * [88] Settings › Sources and syncing: every connected source with its status, last sync, next run and how many
 * applications it feeds, counted from real links. Fictional people, apps, tenants and tokens only; no outside calls.
 */

const SETUP = 'the-old-shared-ui-password';
const ACTOR = {name: 'Morgan Admin', keyId: null};
const NOW = new Date('2026-12-05T10:00:00Z');
const TONIGHT = new Date('2026-12-05T05:17:00Z');
const NEXT_RUN = new Date('2026-12-06T05:17:00Z');
const TENANT = '11111111-2222-4333-8444-555555555555';
const CLIENT = '66666666-7777-4888-9999-aaaaaaaaaaaa';
const SEALED = {secretCiphertext: 'sealed', secretIv: 'iv', secretTag: 'tag', secretHint: 'WXYZ'};
const at = (iso: string) => new Date(iso);

/** A fake GitHub that answers for one repository: its metadata, and the files it holds (others are 404). */
function fakeGitHub(repository: string, files: Record<string, string>, status?: number): typeof fetch {
  return (async (input: string | URL) => {
    if (status) return new Response('{}', {status});
    const url = String(input).replace(GITHUB_API_URL, '');
    if (url === `/repos/${repository}`) return Response.json({default_branch: 'main', pushed_at: '2026-12-04T10:00:00Z', archived: false});
    const file = new RegExp(`^/repos/${repository}/contents/([^?]+)\\?ref=main$`).exec(url)?.[1];
    return file && file in files ? new Response(files[file]) : new Response('{"message":"Not Found"}', {status: 404});
  }) as typeof fetch;
}

describe('[88] connected sources', () => {
  let t: TestDb;
  let workspaceId: string;
  let userId: string;
  const apps: Record<string, string> = {};

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    t = await createTestDb();
    const first = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: 'a long enough password'}, SETUP);
    workspaceId = first.workspaceId;
    userId = first.userId;
    const owner = await createPerson(t.db, workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    for (const name of ['Northwind Portal', 'Harbour Bookings', 'Fabrikam Payroll', 'Old Intranet']) {
      apps[name] = (await createApp(t.db, workspaceId, {name, kind: APP_KIND.inHouse, ownerId: owner.id})).id;
    }
  });

  afterEach(() => vi.unstubAllEnvs());

  const token = (provider: string, label: string) => addCredential(t.db, workspaceId, {provider, label, token: `fictional_token_0123456789_${label.replace(/\W/g, '')}`}, ACTOR);
  const link = async (appName: string, credentialId: string, provider: string = SOURCE_PROVIDER.github, name = 'portal') =>
    linkRepository(t.db, workspaceId, apps[appName], {provider, owner: 'octo-org', project: 'Operations', name, credentialId});
  const readOutcome = (appName: string, outcome: {syncedAt: Date | null; syncError: string | null; updatedAt: Date}) =>
    t.db.update(appRepositories).set(outcome).where(eq(appRepositories.appId, apps[appName]));

  it('AC1: lists every connected source with its status, last sync, next run and how many active applications it feeds, a failing one first', async () => {
    const github = await token(SOURCE_PROVIDER.github, 'Read-only portal token');
    for (const name of ['Northwind Portal', 'Harbour Bookings', 'Old Intranet']) {
      await link(name, github.id);
      await readOutcome(name, {syncedAt: TONIGHT, syncError: null, updatedAt: TONIGHT});
    }
    await archiveApp(t.db, workspaceId, apps['Old Intranet']);
    const devOps = await token(SOURCE_PROVIDER.azureDevOps, 'Contoso code read');
    await link('Fabrikam Payroll', devOps.id, SOURCE_PROVIDER.azureDevOps);
    await readOutcome('Fabrikam Payroll', {syncedAt: at('2026-12-02T05:17:00Z'), syncError: 'Azure DevOps refused the token: rotate it in Settings › Sources and syncing', updatedAt: at('2026-12-05T05:18:00Z')});

    await t.db.insert(azureConnections).values({id: newId(), workspaceId, tenantId: TENANT, clientId: CLIENT, ...SEALED, lastAttemptAt: TONIGHT, lastSuccessAt: TONIGHT, subscriptionCount: 2, skippedCount: 0});
    const resource = (name: string, appName: string | null) => ({
      id: newId(),
      workspaceId,
      resourceId: `/subscriptions/bbbbbbbb-cccc-4ddd-8eee-ffffffffffff/resourcegroups/rg-harbour/providers/microsoft.web/sites/${name}`,
      kind: AZURE_RESOURCE_KIND.appService,
      name,
      resourceGroup: 'rg-harbour',
      subscriptionId: 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff',
      appId: appName ? apps[appName] : null,
      linkedBy: appName ? AZURE_LINK.tag : null,
      firstSeenAt: TONIGHT,
      lastSeenAt: TONIGHT,
    });
    await t.db.insert(azureResources).values([resource('portal-web', 'Northwind Portal'), resource('portal-api', 'Northwind Portal'), resource('bookings-web', 'Harbour Bookings'), resource('scratch-site', null)]);

    await t.db.insert(entraConnections).values({id: newId(), workspaceId, tenantId: TENANT, clientId: CLIENT, ...SEALED, lastAttemptAt: TONIGHT, lastSuccessAt: TONIGHT, signInsCountedAt: TONIGHT});
    await t.db.insert(entraApps).values([
      {id: newId(), workspaceId, entraAppId: 'aaaaaaaa-0000-4000-8000-000000000001', name: 'Figma', appId: apps['Fabrikam Payroll'], firstSeenAt: TONIGHT, lastSeenAt: TONIGHT},
      {id: newId(), workspaceId, entraAppId: 'aaaaaaaa-0000-4000-8000-000000000002', name: 'Slack', appId: null, firstSeenAt: TONIGHT, lastSeenAt: TONIGHT},
    ]);

    const report = (environment: string, receivedAt: Date) => ({id: newId(), workspaceId, appId: apps['Northwind Portal'], buildId: `build-${environment}`, environment, commitSha: 'a1b2c3d', packageCount: 12, receivedAt});
    await t.db.insert(deployReports).values([report('staging', at('2026-12-05T09:10:00Z')), report('production', at('2026-12-05T09:30:00Z'))]);

    const session = (createdAt: Date, expiresAt: Date, revokedAt: Date | null) => ({id: newId(), workspaceId, userId, tokenHash: newId(), agentName: 'Claude Code', createdAt, expiresAt, revokedAt});
    await t.db.insert(userSessions).values([session(at('2026-12-05T09:45:00Z'), at('2026-12-05T10:45:00Z'), null), session(at('2026-12-04T15:00:00Z'), at('2026-12-04T16:00:00Z'), at('2026-12-04T15:20:00Z'))]);

    const sources = await listConnectedSources(t.db, workspaceId, NOW);
    const notToken = {repositories: null, repositoriesNotRead: null, isRevoked: false, codeLinksNotRead: null, codeLinksMissing: null};
    // [143] None of these applications has a Code link yet.
    const codeLinks = {codeLinksNotRead: {total: 0, names: []}, codeLinksMissing: {total: 3, names: ['Fabrikam Payroll', 'Harbour Bookings', 'Northwind Portal']}};
    const failing = {status: SOURCE_SYNC_STATUS.failing, lastSyncAt: at('2026-12-02T05:17:00Z'), lastFailedAt: at('2026-12-05T05:18:00Z'), nextRunAt: NEXT_RUN, appsFed: 1, appsNotUpdated: 1};
    const upToDate = {status: SOURCE_SYNC_STATUS.upToDate, lastSyncAt: TONIGHT, lastFailedAt: null, error: null, nextRunAt: NEXT_RUN, appsNotUpdated: 0, connectedNow: null, ...notToken};
    expect(sources).toEqual([
      {
        id: devOps.id,
        kind: CONNECTED_SOURCE_KIND.azureDevOps,
        scope: 'Contoso code read',
        ...failing,
        error: 'Azure DevOps refused the token: rotate it in Settings › Sources and syncing',
        connectedNow: null,
        repositories: 1,
        repositoriesNotRead: 0,
        isRevoked: false,
        ...codeLinks,
      },
      {id: github.id, kind: CONNECTED_SOURCE_KIND.github, scope: 'Read-only portal token', ...upToDate, appsFed: 2, repositories: 2, repositoriesNotRead: 0, ...codeLinks},
      {id: CONNECTED_SOURCE_KIND.azure, kind: CONNECTED_SOURCE_KIND.azure, scope: TENANT, ...upToDate, appsFed: 2},
      {id: CONNECTED_SOURCE_KIND.entra, kind: CONNECTED_SOURCE_KIND.entra, scope: TENANT, ...upToDate, appsFed: 1},
      {id: CONNECTED_SOURCE_KIND.deployReports, kind: CONNECTED_SOURCE_KIND.deployReports, scope: null, ...upToDate, lastSyncAt: at('2026-12-05T09:30:00Z'), nextRunAt: null, appsFed: 1},
      {id: CONNECTED_SOURCE_KIND.mcp, kind: CONNECTED_SOURCE_KIND.mcp, scope: null, ...upToDate, lastSyncAt: at('2026-12-05T09:45:00Z'), nextRunAt: null, appsFed: null, connectedNow: 1},
    ]);
  }, 60_000);

  it('a source that has never been read says so: a token with no repository, Azure not read yet, Entra ID since its secret was replaced, no deploy report and no assistant', async () => {
    const github = await token(SOURCE_PROVIDER.github, 'Read-only portal token');
    await t.db.insert(azureConnections).values({id: newId(), workspaceId, tenantId: TENANT, clientId: CLIENT, ...SEALED});
    await t.db.insert(entraConnections).values({id: newId(), workspaceId, tenantId: TENANT, clientId: CLIENT, ...SEALED, lastAttemptAt: TONIGHT, lastSuccessAt: TONIGHT, credentialsChangedAt: at('2026-12-05T09:00:00Z')});

    const sources = await listConnectedSources(t.db, workspaceId, NOW);
    expect(sources.map(({kind, status, appsFed}) => ({kind, status, appsFed}))).toEqual([
      {kind: CONNECTED_SOURCE_KIND.github, status: SOURCE_SYNC_STATUS.notReadYet, appsFed: 0},
      {kind: CONNECTED_SOURCE_KIND.azure, status: SOURCE_SYNC_STATUS.notReadYet, appsFed: 0},
      {kind: CONNECTED_SOURCE_KIND.entra, status: SOURCE_SYNC_STATUS.notReadYet, appsFed: 0},
      {kind: CONNECTED_SOURCE_KIND.deployReports, status: SOURCE_SYNC_STATUS.notReadYet, appsFed: 0},
      {kind: CONNECTED_SOURCE_KIND.mcp, status: SOURCE_SYNC_STATUS.notReadYet, appsFed: null},
    ]);
    expect(sources.find((source) => source.id === github.id)?.lastSyncAt).toBeNull();
  }, 60_000);

  it('one repository a token cannot read makes the token failing, never fine; a repository with no package file is a read that answered', async () => {
    const github = await token(SOURCE_PROVIDER.github, 'Read-only portal token');
    const packageFile = {'package.json': JSON.stringify({dependencies: {express: '4.21.2'}})};
    await link('Northwind Portal', github.id, SOURCE_PROVIDER.github, 'portal');
    await link('Harbour Bookings', github.id, SOURCE_PROVIDER.github, 'bookings');
    await link('Fabrikam Payroll', github.id, SOURCE_PROVIDER.github, 'payroll');
    await syncRepository(t.db, workspaceId, apps['Northwind Portal'], fakeGitHub('octo-org/portal', packageFile), TONIGHT);
    await syncRepository(t.db, workspaceId, apps['Harbour Bookings'], fakeGitHub('octo-org/bookings', {}), TONIGHT);
    await syncRepository(t.db, workspaceId, apps['Fabrikam Payroll'], fakeGitHub('octo-org/payroll', packageFile), TONIGHT);
    expect((await listConnectedSources(t.db, workspaceId, NOW))[0]).toMatchObject({kind: CONNECTED_SOURCE_KIND.github, status: SOURCE_SYNC_STATUS.upToDate, error: null, appsFed: 3});

    await syncRepository(t.db, workspaceId, apps['Fabrikam Payroll'], fakeGitHub('octo-org/payroll', {}, 404), TONIGHT);
    expect((await listConnectedSources(t.db, workspaceId, NOW))[0]).toMatchObject({
      kind: CONNECTED_SOURCE_KIND.github,
      status: SOURCE_SYNC_STATUS.failing,
      error: 'Repository not found, or the token cannot read it',
      appsFed: 3,
      appsNotUpdated: 1,
    });
  }, 60_000);

  it('a token is up to date only once every repository was read with its current secret: one never read, or all read before it was replaced, is not read yet', async () => {
    const github = await token(SOURCE_PROVIDER.github, 'Read-only portal token');
    await link('Northwind Portal', github.id, SOURCE_PROVIDER.github, 'portal');
    await link('Harbour Bookings', github.id, SOURCE_PROVIDER.github, 'bookings');
    await syncRepository(t.db, workspaceId, apps['Northwind Portal'], fakeGitHub('octo-org/portal', {'package.json': JSON.stringify({dependencies: {express: '4.21.2'}})}), TONIGHT);
    const partly = (await listConnectedSources(t.db, workspaceId, NOW))[0];
    expect(partly).toMatchObject({status: SOURCE_SYNC_STATUS.notReadYet, appsFed: 1, repositories: 2, repositoriesNotRead: 1});

    await syncRepository(t.db, workspaceId, apps['Harbour Bookings'], fakeGitHub('octo-org/bookings', {}, 404), TONIGHT);
    expect((await listConnectedSources(t.db, workspaceId, NOW))[0]).toMatchObject({status: SOURCE_SYNC_STATUS.failing, error: 'Repository not found, or the token cannot read it'});

    // A new token: what was read, and the failure, were with the old one, so it is not read yet and fails nothing yet.
    await rotateCredential(t.db, workspaceId, github.id, {token: 'fictional_token_9876543210_REPLACED'}, ACTOR);
    const replaced = (await listConnectedSources(t.db, workspaceId, NOW))[0];
    expect(replaced).toMatchObject({status: SOURCE_SYNC_STATUS.notReadYet, error: null, lastFailedAt: null, appsFed: 1, appsNotUpdated: 0, repositories: 2, repositoriesNotRead: 2});
    expect(replaced.lastSyncAt).not.toBeNull();
  }, 60_000);

  it('a revoked token that active applications still use is failing, says where to relink them and is never tried again; one no application uses is not listed', async () => {
    const used = await token(SOURCE_PROVIDER.github, 'Old portal token');
    await link('Northwind Portal', used.id, SOURCE_PROVIDER.github, 'portal');
    await link('Harbour Bookings', used.id, SOURCE_PROVIDER.github, 'bookings');
    await syncRepository(t.db, workspaceId, apps['Northwind Portal'], fakeGitHub('octo-org/portal', {'package.json': JSON.stringify({dependencies: {express: '4.21.2'}})}), TONIGHT);
    const unused = await token(SOURCE_PROVIDER.github, 'Never used token');
    await revokeCredential(t.db, workspaceId, used.id, ACTOR);
    await revokeCredential(t.db, workspaceId, unused.id, ACTOR);

    const sources = await listConnectedSources(t.db, workspaceId, NOW);
    expect(sources.filter((source) => source.kind === CONNECTED_SOURCE_KIND.github)).toEqual([
      {
        id: used.id,
        kind: CONNECTED_SOURCE_KIND.github,
        scope: 'Old portal token',
        status: SOURCE_SYNC_STATUS.failing,
        lastSyncAt: expect.any(Date),
        lastFailedAt: expect.any(Date),
        error: 'The token was revoked: add a token that can read these repositories, and each application with a Code link is linked to it once it is connected',
        nextRunAt: null,
        appsFed: 1,
        appsNotUpdated: 2,
        connectedNow: null,
        repositories: 2,
        repositoriesNotRead: 2,
        isRevoked: true,
        codeLinksNotRead: {total: 0, names: []},
        codeLinksMissing: {total: 4, names: ['Fabrikam Payroll', 'Harbour Bookings', 'Northwind Portal', 'Old Intranet']},
      },
    ]);
  }, 60_000);

  it('[143] AC5/AC8: a code host names the active applications whose Code link there no token reads, and those with code but no Code link; never a bought, infrastructure or archived one', async () => {
    const github = await token(SOURCE_PROVIDER.github, 'Harbour repositories');
    await token(SOURCE_PROVIDER.azureDevOps, 'Contoso code read');
    const codeLink = (name: string, repositoryUrl: string) => updateApp(t.db, workspaceId, apps[name], {repositoryUrl});
    await codeLink('Harbour Bookings', 'https://github.com/harbour-digital/harbour-bookings');
    await codeLink('Northwind Portal', 'https://github.com/octo-org/portal');
    await link('Northwind Portal', github.id);
    await codeLink('Fabrikam Payroll', 'https://dev.azure.com/contoso/Payroll/_git/payroll-api');
    await codeLink('Old Intranet', 'https://github.com/octo-org/intranet');
    await archiveApp(t.db, workspaceId, apps['Old Intranet']);
    const ownerId = (await createPerson(t.db, workspaceId, {name: 'Casey Owner', email: 'casey@example.test'})).id;
    for (const [name, kind] of [['Tide Tables', APP_KIND.inHouse], ['Crew Rota', APP_KIND.saas], ['Core Network', APP_KIND.infrastructure]]) {
      await createApp(t.db, workspaceId, {name, kind, ownerId});
    }

    const codeHosts = (await listConnectedSources(t.db, workspaceId, NOW)).filter((source) => source.kind === CONNECTED_SOURCE_KIND.github || source.kind === CONNECTED_SOURCE_KIND.azureDevOps);
    const missing = {total: 1, names: ['Tide Tables']};
    expect(Object.fromEntries(codeHosts.map(({kind, codeLinksNotRead, codeLinksMissing}) => [kind, {codeLinksNotRead, codeLinksMissing}]))).toEqual({
      [CONNECTED_SOURCE_KIND.github]: {codeLinksNotRead: {total: 1, names: ['Harbour Bookings']}, codeLinksMissing: missing},
      [CONNECTED_SOURCE_KIND.azureDevOps]: {codeLinksNotRead: {total: 1, names: ['Fabrikam Payroll']}, codeLinksMissing: missing},
    });
  }, 60_000);

  it('Entra ID that listed its apps but could not count sign-ins is partly read, not up to date', async () => {
    const error = 'Microsoft Graph refused to list sign-ins: grant AuditLog.Read.All (with an Entra ID P1 or P2 licence) with admin consent';
    await t.db.insert(entraConnections).values({id: newId(), workspaceId, tenantId: TENANT, clientId: CLIENT, ...SEALED, lastAttemptAt: TONIGHT, lastSuccessAt: TONIGHT, signInsError: error});
    expect((await listConnectedSources(t.db, workspaceId, NOW))[0]).toMatchObject({kind: CONNECTED_SOURCE_KIND.entra, status: SOURCE_SYNC_STATUS.partial, error, lastSyncAt: TONIGHT});
  }, 60_000);

  it('the next run is the daily job of infra/main.bicep: later today before it starts, tomorrow from the minute it starts', () => {
    const bicep = readFileSync(path.join(process.cwd(), 'infra/main.bicep'), 'utf8');
    expect(/cronExpression: '(\d+) (\d+) \* \* \*'/.exec(bicep)?.slice(1).map(Number)).toEqual([DAILY_JOB_UTC.minute, DAILY_JOB_UTC.hour]);
    expect(nextDailyRun(at('2026-12-05T05:16:59Z'))).toEqual(TONIGHT);
    expect(nextDailyRun(TONIGHT)).toEqual(NEXT_RUN);
    expect(nextDailyRun(at('2026-12-31T23:59:00Z'))).toEqual(at('2027-01-01T05:17:00Z'));
  });
});
