import {randomBytes} from 'node:crypto';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, AZURE_DEVOPS_URL, SOURCE_PROVIDER} from '@/lib/constants';
import {appDependencies, appRepositories, sourceCredentials} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApp} from './apps';
import {createPerson} from './people';
import {addCredential, linkRepository, revokeCredential, rotateCredential, syncRepository} from './source-sync';

/** [43] Read-only Azure DevOps sync against a fake Azure DevOps API, through the same link and import as GitHub. Fictional data only. */

const PAT = 'fictionalazuredevopspat0123456789abcdefghijklmnopq';
const ACTOR = {name: 'Morgan Admin', keyId: null};
const LOCK = JSON.stringify({lockfileVersion: 3, packages: {'': {dependencies: {react: '^19.0.0'}}, 'node_modules/react': {version: '19.1.0'}}});
const REPO = `${AZURE_DEVOPS_URL}/contoso/Customer%20Portal/_apis/git/repositories/portal-web`;

/** A fake Azure DevOps: the repository's metadata, its last push and whichever root files it holds; every call is recorded. */
function fakeAzure(files: Record<string, string>, options: {status?: number; disabled?: boolean} = {}) {
  const calls: {url: string; authorization: string}[] = [];
  const send = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({url, authorization: (init?.headers as Record<string, string>).authorization});
    if (options.status) return new Response('<html>Sign in</html>', {status: options.status});
    const [path, query] = url.split('?');
    if (path === REPO) return Response.json({defaultBranch: 'refs/heads/main', isDisabled: options.disabled ?? false});
    if (path === `${REPO}/pushes`) return Response.json({value: [{date: '2026-11-26T08:00:00Z'}]});
    const file = new URLSearchParams(query).get('path')?.replace(/^\//, '');
    return path === `${REPO}/items` && file && file in files ? new Response(files[file]) : new Response('{}', {status: 404});
  });
  return {send: send as unknown as typeof fetch, calls};
}

describe('[43] Azure DevOps sync', () => {
  let t: TestDb;
  let appId: string;

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    t = await createTestDb();
    const avery = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    appId = (await createApp(t.db, t.workspaceId, {name: 'Customer Portal', kind: APP_KIND.inHouse, ownerId: avery.id})).id;
  });

  afterEach(() => vi.unstubAllEnvs());

  const linked = async () => {
    const credential = await addCredential(t.db, t.workspaceId, {provider: SOURCE_PROVIDER.azureDevOps, label: 'Code read', token: PAT}, ACTOR);
    await linkRepository(t.db, t.workspaceId, appId, {provider: SOURCE_PROVIDER.azureDevOps, owner: 'contoso', project: 'Customer Portal', name: 'portal-web', credentialId: credential.id});
    return credential;
  };

  it('AC1: a sync reads the metadata, the last push and the agreed manifest files only, with the PAT as basic auth', async () => {
    await linked();
    const azure = fakeAzure({'package-lock.json': LOCK, 'secrets.txt': 'never read'});
    expect(await syncRepository(t.db, t.workspaceId, appId, azure.send)).toMatchObject({isOk: true, manifestFile: 'package-lock.json'});
    expect(azure.calls.map((call) => call.url.split('?')[0].replace(REPO, '') || 'metadata')).toEqual(['metadata', '/pushes', '/items', '/items', '/items', '/items']);
    expect(azure.calls.slice(2).map((call) => new URLSearchParams(call.url.split('?')[1]).get('path'))).toEqual(['/package.json', '/package-lock.json', '/pnpm-lock.yaml', '/yarn.lock']);
    expect(azure.calls.every((call) => call.authorization === `Basic ${Buffer.from(`:${PAT}`).toString('base64')}`)).toBe(true);
  }, 60_000);

  it('AC2: it uses the same link and the same dependency import as GitHub; a repository disabled later reads as archived and keeps what was read', async () => {
    await linked();
    await syncRepository(t.db, t.workspaceId, appId, fakeAzure({'package.json': JSON.stringify({dependencies: {express: '4.21.2'}})}).send);
    const disabled = fakeAzure({}, {disabled: true});
    expect(await syncRepository(t.db, t.workspaceId, appId, disabled.send)).toMatchObject({isOk: true, error: expect.stringMatching(/disabled/)});
    expect(disabled.calls).toHaveLength(1);
    expect(await t.db.select({name: appDependencies.name, source: appDependencies.source}).from(appDependencies)).toEqual([{name: 'express', source: 'import'}]);
    const [repo] = await t.db.select().from(appRepositories);
    expect({provider: repo.provider, project: repo.project, branch: repo.defaultBranch, archived: repo.isArchived, pushed: repo.lastPushAt?.toISOString(), file: repo.manifestFile}).toEqual({
      provider: SOURCE_PROVIDER.azureDevOps,
      project: 'Customer Portal',
      branch: 'main',
      archived: true,
      pushed: '2026-11-26T08:00:00.000Z',
      file: 'package.json',
    });
  }, 60_000);

  it('AC1 (of [42]): encrypted credential, rotation and revocation, and a token that Azure DevOps answers with its sign-in page is a reason, not a success', async () => {
    const credential = await linked();
    const [stored] = await t.db.select().from(sourceCredentials);
    expect(JSON.stringify(stored)).not.toContain(PAT);
    for (const status of [203, 401, 302]) {
      expect(await syncRepository(t.db, t.workspaceId, appId, fakeAzure({}, {status}).send)).toMatchObject({isOk: false, error: expect.stringMatching(/refused the token/)});
    }
    const rotated = `${PAT}rotated`;
    await rotateCredential(t.db, t.workspaceId, credential.id, {token: rotated}, ACTOR);
    const azure = fakeAzure({'package-lock.json': LOCK});
    await syncRepository(t.db, t.workspaceId, appId, azure.send);
    expect(azure.calls[0].authorization).toBe(`Basic ${Buffer.from(`:${rotated}`).toString('base64')}`);
    await revokeCredential(t.db, t.workspaceId, credential.id, ACTOR);
    expect(await syncRepository(t.db, t.workspaceId, appId, fakeAzure({}).send)).toMatchObject({isOk: false, error: expect.stringMatching(/revoked/)});
  }, 60_000);

  it('a GitHub token cannot link an Azure DevOps repository, and names that could steer the URL are refused', async () => {
    const github = await addCredential(t.db, t.workspaceId, {provider: SOURCE_PROVIDER.github, label: 'GitHub', token: 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop'}, ACTOR);
    await expect(linkRepository(t.db, t.workspaceId, appId, {provider: SOURCE_PROVIDER.azureDevOps, owner: 'contoso', project: 'Portal', name: 'web', credentialId: github.id})).rejects.toThrow(/same code host/);
    const azure = await addCredential(t.db, t.workspaceId, {provider: SOURCE_PROVIDER.azureDevOps, label: 'Azure', token: PAT}, ACTOR);
    for (const [project, name] of [['../x', 'web'], ['Portal', 'web?x=1'], ['Portal', 'web/x'], ['', 'web']]) {
      await expect(linkRepository(t.db, t.workspaceId, appId, {provider: SOURCE_PROVIDER.azureDevOps, owner: 'contoso', project, name, credentialId: azure.id})).rejects.toThrow();
    }
  }, 60_000);
});
