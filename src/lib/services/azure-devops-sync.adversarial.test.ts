import {randomBytes} from 'node:crypto';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, AZURE_DEVOPS_URL, GITHUB_API_URL, SOURCE_PROVIDER} from '@/lib/constants';
import {appRepositories} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApp} from './apps';
import {createPerson} from './people';
import {addCredential, getRepository, linkRepository, syncAllRepositories, syncRepository} from './source-sync';

/** ADV43 Azure DevOps sync through the shared link and import, against fake code hosts (adversarial). Fictional data only. */

const PAT = 'fictionalazuredevopspat0123456789abcdefghijklmnopq';
const GITHUB_TOKEN = 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop';
const ACTOR = {name: 'Morgan Admin', keyId: null};
const LOCK = JSON.stringify({lockfileVersion: 3, packages: {'': {dependencies: {react: '^19.0.0'}}, 'node_modules/react': {version: '19.1.0'}}});
const REPO = `${AZURE_DEVOPS_URL}/contoso/Portal/_apis/git/repositories/portal-web`;
const PUSHED = '2026-11-26T08:00:00.000Z';

/** Fake GitHub and Azure DevOps behind one fetch; `pushes` sets how Azure DevOps answers the pushes call. */
function fakeHosts(options: {pushes?: number} = {}) {
  const calls: {url: string; authorization: string}[] = [];
  const send = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({url, authorization: (init?.headers as Record<string, string>).authorization});
    const [path, query] = url.split('?');
    if (path === REPO) return Response.json({defaultBranch: 'refs/heads/main', isDisabled: false});
    if (path === `${REPO}/pushes`) {
      return options.pushes ? new Response('<html>Sign in</html>', {status: options.pushes}) : Response.json({value: [{date: '2026-11-26T08:00:00Z'}]});
    }
    if (path === `${REPO}/items`) return new URLSearchParams(query).get('path') === '/package-lock.json' ? new Response(LOCK) : new Response('{}', {status: 404});
    if (path === `${GITHUB_API_URL}/repos/octo-org/portal`) return Response.json({default_branch: 'main', pushed_at: '2026-11-27T10:00:00Z', archived: false});
    if (path === `${GITHUB_API_URL}/repos/octo-org/portal/contents/package-lock.json`) return new Response(LOCK);
    return new Response('{}', {status: 404});
  });
  return {send: send as unknown as typeof fetch, calls};
}

describe('ADV43 Azure DevOps sync (adversarial)', () => {
  let t: TestDb;
  let appId: string;

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    t = await createTestDb();
    const avery = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    appId = (await createApp(t.db, t.workspaceId, {name: 'Customer Portal', kind: APP_KIND.inHouse, ownerId: avery.id})).id;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const linkAzure = async (forApp = appId) => {
    const credential = await addCredential(t.db, t.workspaceId, {provider: SOURCE_PROVIDER.azureDevOps, label: 'Code read', token: PAT}, ACTOR);
    await linkRepository(t.db, t.workspaceId, forApp, {provider: SOURCE_PROVIDER.azureDevOps, owner: 'contoso', project: 'Portal', name: 'portal-web', credentialId: credential.id});
    return credential;
  };

  it('ADV43-10: when the pushes call fails, the last push read before is kept and the sync says why (source-sync: "A failed read keeps what was read before and says why")', async () => {
    await linkAzure();
    expect(await syncRepository(t.db, t.workspaceId, appId, fakeHosts().send)).toMatchObject({isOk: true});
    expect((await getRepository(t.db, t.workspaceId, appId))?.lastPushAt?.toISOString()).toBe(PUSHED);
    const outcomes: Record<number, unknown> = {};
    for (const status of [203, 429, 500, 503]) {
      const result = await syncRepository(t.db, t.workspaceId, appId, fakeHosts({pushes: status}).send);
      const repo = await getRepository(t.db, t.workspaceId, appId);
      outcomes[status] = {lastPushKept: repo?.lastPushAt?.toISOString() === PUSHED, saysWhy: result.error !== null || repo?.syncError !== null};
    }
    expect(outcomes).toEqual({203: {lastPushKept: true, saysWhy: true}, 429: {lastPushKept: true, saysWhy: true}, 500: {lastPushKept: true, saysWhy: true}, 503: {lastPushKept: true, saysWhy: true}});
  }, 60_000);

  it('ADV43-11: relinking an app from Azure DevOps to GitHub keeps no stale project, and each read goes only to its own host with its own token', async () => {
    await linkAzure();
    const github = await addCredential(t.db, t.workspaceId, {provider: SOURCE_PROVIDER.github, label: 'GitHub', token: GITHUB_TOKEN}, ACTOR);
    const relinked = await linkRepository(t.db, t.workspaceId, appId, {provider: SOURCE_PROVIDER.github, owner: 'octo-org', project: 'Portal', name: 'portal', credentialId: github.id});
    expect(relinked).toMatchObject({provider: SOURCE_PROVIDER.github, project: null, owner: 'octo-org', name: 'portal'});
    const hosts = fakeHosts();
    expect(await syncRepository(t.db, t.workspaceId, appId, hosts.send)).toMatchObject({isOk: true, manifestFile: 'package-lock.json'});
    expect(hosts.calls.every((call) => call.url.startsWith(GITHUB_API_URL) && call.authorization === `Bearer ${GITHUB_TOKEN}`)).toBe(true);
  }, 60_000);

  it('ADV43-12: with one GitHub and one Azure DevOps link, the daily job never sends a token to the other code host', async () => {
    const avery = await createPerson(t.db, t.workspaceId, {name: 'Riley Owner', email: 'riley@example.test'});
    const second = (await createApp(t.db, t.workspaceId, {name: 'Northwind Portal', kind: APP_KIND.inHouse, ownerId: avery.id})).id;
    await linkAzure();
    const github = await addCredential(t.db, t.workspaceId, {provider: SOURCE_PROVIDER.github, label: 'GitHub', token: GITHUB_TOKEN}, ACTOR);
    await linkRepository(t.db, t.workspaceId, second, {owner: 'octo-org', name: 'portal', credentialId: github.id});
    const hosts = fakeHosts();
    expect(await syncAllRepositories(t.db, t.workspaceId, hosts.send)).toEqual({synced: 2, failed: 0, notRead: 0});
    const basic = `Basic ${Buffer.from(`:${PAT}`).toString('base64')}`;
    expect(hosts.calls.filter((call) => call.url.startsWith(AZURE_DEVOPS_URL)).every((call) => call.authorization === basic)).toBe(true);
    expect(hosts.calls.filter((call) => call.url.startsWith(GITHUB_API_URL)).every((call) => call.authorization === `Bearer ${GITHUB_TOKEN}`)).toBe(true);
  }, 60_000);

  it('ADV43-13: an Azure DevOps token cannot link a GitHub repository, not even when the provider is left out', async () => {
    const azure = await addCredential(t.db, t.workspaceId, {provider: SOURCE_PROVIDER.azureDevOps, label: 'Code read', token: PAT}, ACTOR);
    await expect(linkRepository(t.db, t.workspaceId, appId, {owner: 'octo-org', name: 'portal', credentialId: azure.id})).rejects.toThrow(/same code host/);
    await expect(linkRepository(t.db, t.workspaceId, appId, {provider: SOURCE_PROVIDER.github, owner: 'contoso', project: 'Portal', name: 'portal-web', credentialId: azure.id})).rejects.toThrow(/same code host/);
    await expect(linkRepository(t.db, t.workspaceId, appId, {provider: 'Azure_DevOps', owner: 'contoso', project: 'Portal', name: 'portal-web', credentialId: azure.id})).rejects.toThrow(/provider/);
    expect(await t.db.select().from(appRepositories)).toEqual([]);
  }, 60_000);

  it('ADV43-14: an Azure DevOps link needs a project: a missing, blank or non-text one is refused before anything is stored', async () => {
    const azure = await addCredential(t.db, t.workspaceId, {provider: SOURCE_PROVIDER.azureDevOps, label: 'Code read', token: PAT}, ACTOR);
    for (const project of [undefined, null, '', '   ', 42, ['Portal'], {name: 'Portal'}]) {
      await expect(linkRepository(t.db, t.workspaceId, appId, {provider: SOURCE_PROVIDER.azureDevOps, owner: 'contoso', project, name: 'portal-web', credentialId: azure.id})).rejects.toThrow(/project/);
    }
    expect(await t.db.select().from(appRepositories)).toEqual([]);
  }, 60_000);

  it('ADV43-15: a failed Azure DevOps read logs nothing that holds the PAT', async () => {
    const logs = [vi.spyOn(console, 'log'), vi.spyOn(console, 'error'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'info')];
    await linkAzure();
    const basic = Buffer.from(`:${PAT}`).toString('base64');
    for (const status of [203, 302, 401, 403, 404, 500]) {
      await syncRepository(t.db, t.workspaceId, appId, vi.fn(async () => new Response(`${PAT} ${basic}`, {status})) as unknown as typeof fetch);
    }
    await syncRepository(t.db, t.workspaceId, appId, vi.fn(async () => {
      throw new Error(`socket hang up ${basic}`);
    }) as unknown as typeof fetch);
    const logged = JSON.stringify(logs.flatMap((spy) => spy.mock.calls));
    const [row] = await t.db.select().from(appRepositories);
    expect(logged).not.toContain(PAT);
    expect(logged).not.toContain(basic);
    expect(row.syncError ?? '').not.toContain(basic);
  }, 60_000);

  it('ADV43-16 (REASONED, assumed status): a disabled repository, which Azure DevOps keeps discoverable but whose content it refuses, is stored as disabled (docs/api.md: "whether it is disabled (shown as archived)")', async () => {
    await linkAzure();
    // Microsoft (repository-settings, "Disable repository"): "disables access to the repository, including builds and
    // pull requests, but keeps the repository discoverable". Assumed here: metadata answers, every other call is a 403.
    const disabled = vi.fn(async (input: string | URL) => {
      const path = String(input).split('?')[0];
      return path === REPO ? Response.json({defaultBranch: 'refs/heads/main', isDisabled: true}) : new Response('{"message":"TF401019"}', {status: 403});
    }) as unknown as typeof fetch;
    const result = await syncRepository(t.db, t.workspaceId, appId, disabled);
    const repo = await getRepository(t.db, t.workspaceId, appId);
    expect({isArchived: repo?.isArchived, error: result.error}).toEqual({isArchived: true, error: expect.not.stringMatching(/lacks Code \(Read\)/)});
  }, 60_000);

  it('ADV43-18: an answer with no default branch (an emptied repository) or a missing repository keeps what was read before and says why', async () => {
    await linkAzure();
    await syncRepository(t.db, t.workspaceId, appId, fakeHosts().send);
    const before = await getRepository(t.db, t.workspaceId, appId);
    for (const answer of [() => Response.json({isDisabled: false}), () => new Response('{}', {status: 404})]) {
      const result = await syncRepository(t.db, t.workspaceId, appId, vi.fn(async () => answer()) as unknown as typeof fetch);
      const after = await getRepository(t.db, t.workspaceId, appId);
      expect(result).toMatchObject({isOk: false, error: expect.any(String)});
      expect({branch: after?.defaultBranch, pushed: after?.lastPushAt, file: after?.manifestFile, synced: after?.syncedAt}).toEqual({branch: before?.defaultBranch, pushed: before?.lastPushAt, file: before?.manifestFile, synced: before?.syncedAt});
    }
  }, 60_000);

  it('ADV43-17 (found, not caused by [43]): relinking an app to GitHub while an Azure DevOps sync is in flight does not leave the Azure DevOps read on the GitHub link', async () => {
    await linkAzure();
    const github = await addCredential(t.db, t.workspaceId, {provider: SOURCE_PROVIDER.github, label: 'GitHub', token: GITHUB_TOKEN}, ACTOR);
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let paused: () => void = () => {};
    const reached = new Promise<void>((resolve) => {
      paused = resolve;
    });
    const hosts = fakeHosts();
    const slow = (async (input: string | URL, init?: RequestInit) => {
      if (String(input).split('?')[0] === `${REPO}/items`) {
        paused();
        await gate;
      }
      return hosts.send(input, init);
    }) as typeof fetch;
    const inFlight = syncRepository(t.db, t.workspaceId, appId, slow);
    await reached;
    await linkRepository(t.db, t.workspaceId, appId, {provider: SOURCE_PROVIDER.github, owner: 'octo-org', name: 'portal', credentialId: github.id});
    release();
    await inFlight;
    const repo = await getRepository(t.db, t.workspaceId, appId);
    expect({provider: repo?.provider, owner: repo?.owner, syncedAt: repo?.syncedAt, manifestFile: repo?.manifestFile}).toEqual({provider: SOURCE_PROVIDER.github, owner: 'octo-org', syncedAt: null, manifestFile: null});
  }, 60_000);
});
