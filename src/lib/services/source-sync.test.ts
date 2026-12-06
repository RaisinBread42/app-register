import {randomBytes} from 'node:crypto';
import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, AUDIT_ACTION, GITHUB_API_URL, MANIFEST_FILES} from '@/lib/constants';
import {appDependencies, appRepositories, auditEvents, sourceCredentials} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApp} from './apps';
import {createPerson} from './people';
import {addCredential, linkRepository, listCredentials, revokeCredential, rotateCredential, syncAllRepositories, syncRepository} from './source-sync';

/** [42] Read-only GitHub sync against a fake GitHub API: what is read, encrypted tokens, rotation and revocation. Fictional data only. */

const TOKEN = 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop';
const ACTOR = {name: 'Morgan Admin', keyId: null};
const LOCK = JSON.stringify({lockfileVersion: 3, packages: {'': {dependencies: {react: '^19.0.0'}}, 'node_modules/react': {version: '19.1.0'}}});

/** A fake GitHub: the repository's metadata and whichever files it holds; every call is recorded. */
function fakeGitHub(files: Record<string, string>, options: {status?: number; archived?: boolean} = {}) {
  const calls: {url: string; headers: Record<string, string>}[] = [];
  const send = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({url, headers: init?.headers as Record<string, string>});
    if (options.status) return new Response('{}', {status: options.status});
    const path = url.replace(GITHUB_API_URL, '');
    if (path === '/repos/octo-org/portal') return Response.json({default_branch: 'main', pushed_at: '2026-11-27T10:00:00Z', archived: options.archived ?? false});
    const file = /^\/repos\/octo-org\/portal\/contents\/([^?]+)\?ref=main$/.exec(path)?.[1];
    return file && file in files ? new Response(files[file]) : new Response('{"message":"Not Found"}', {status: 404});
  });
  return {send: send as unknown as typeof fetch, calls};
}

describe('[42] GitHub sync', () => {
  let t: TestDb;
  let appId: string;

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    t = await createTestDb();
    const avery = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    appId = (await createApp(t.db, t.workspaceId, {name: 'Northwind Portal', kind: APP_KIND.inHouse, ownerId: avery.id})).id;
  });

  afterEach(() => vi.unstubAllEnvs());

  const linked = async () => {
    const credential = await addCredential(t.db, t.workspaceId, {label: 'Read-only portal token', token: TOKEN}, ACTOR);
    await linkRepository(t.db, t.workspaceId, appId, {owner: 'octo-org', name: 'portal', credentialId: credential.id});
    return credential;
  };

  it('AC1/AC4: a sync reads the repository metadata and the agreed manifest files only, nothing else, read-only', async () => {
    await linked();
    const github = fakeGitHub({'package-lock.json': LOCK, 'README.md': 'secret plans'});
    await syncRepository(t.db, t.workspaceId, appId, github.send);
    // [132] package.json (for packageManager), then each lockfile: the choice needs to know which are there.
    expect(github.calls.map((call) => call.url.replace(GITHUB_API_URL, ''))).toEqual([
      '/repos/octo-org/portal',
      '/repos/octo-org/portal/contents/package.json?ref=main',
      '/repos/octo-org/portal/contents/package-lock.json?ref=main',
      '/repos/octo-org/portal/contents/pnpm-lock.yaml?ref=main',
      '/repos/octo-org/portal/contents/yarn.lock?ref=main',
    ]);
    expect(github.calls.every((call) => call.headers.authorization === `Bearer ${TOKEN}`)).toBe(true);
    expect(MANIFEST_FILES).toEqual(['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'package.json']);
  }, 60_000);

  it('AC2: linking and syncing imports the declared dependencies and the metadata; package.json is read when there is no lockfile; the daily job syncs every link', async () => {
    await linked();
    const result = await syncRepository(t.db, t.workspaceId, appId, fakeGitHub({'package-lock.json': LOCK}, {archived: true}).send, new Date('2026-11-29T05:00:00Z'));
    expect(result).toEqual({appId, isOk: true, manifestFile: 'package-lock.json', error: null});
    expect((await t.db.select({name: appDependencies.name, version: appDependencies.currentVersion}).from(appDependencies))).toEqual([{name: 'react', version: '19.1.0'}]);
    const [repo] = await t.db.select().from(appRepositories);
    expect({branch: repo.defaultBranch, archived: repo.isArchived, pushed: repo.lastPushAt?.toISOString(), file: repo.manifestFile}).toEqual({branch: 'main', archived: true, pushed: '2026-11-27T10:00:00.000Z', file: 'package-lock.json'});

    const onlyPackage = fakeGitHub({'package.json': JSON.stringify({dependencies: {express: '4.21.2'}})});
    expect(await syncAllRepositories(t.db, t.workspaceId, onlyPackage.send)).toEqual({synced: 1, failed: 0, notRead: 0});
    expect(onlyPackage.calls.map((call) => call.url.split('/contents/')[1] ?? 'metadata')).toEqual(['metadata', 'package.json?ref=main', 'package-lock.json?ref=main', 'pnpm-lock.yaml?ref=main', 'yarn.lock?ref=main']);
  }, 60_000);

  it('AC3: the token is stored only encrypted and shown by its last four characters; rotating replaces it; revoking stops every sync', async () => {
    const logs = [vi.spyOn(console, 'log'), vi.spyOn(console, 'error'), vi.spyOn(console, 'warn')];
    const credential = await linked();
    const [stored] = await t.db.select().from(sourceCredentials);
    expect(JSON.stringify(stored)).not.toContain(TOKEN);
    expect((await listCredentials(t.db, t.workspaceId))[0]).toMatchObject({id: credential.id, hint: 'mnop', isRevoked: false, repositories: 1});

    const rotated = 'github_pat_11FICTIONAL1111111111_rotatedtokenvalue';
    await rotateCredential(t.db, t.workspaceId, credential.id, {token: rotated}, ACTOR);
    const github = fakeGitHub({'package-lock.json': LOCK});
    await syncRepository(t.db, t.workspaceId, appId, github.send);
    expect(github.calls[0].headers.authorization).toBe(`Bearer ${rotated}`);

    await revokeCredential(t.db, t.workspaceId, credential.id, ACTOR);
    const afterRevoke = fakeGitHub({'package-lock.json': LOCK});
    expect(await syncRepository(t.db, t.workspaceId, appId, afterRevoke.send)).toMatchObject({isOk: false, error: expect.stringMatching(/revoked/)});
    expect(afterRevoke.calls).toEqual([]);
    expect((await listCredentials(t.db, t.workspaceId))[0].isRevoked).toBe(true);
    const events = await t.db.select({to: auditEvents.toValue}).from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.sourceCredentialChanged));
    expect(events.map((event) => event.to)).toEqual(['added', 'rotated', 'revoked']);
    expect(JSON.stringify(logs.flatMap((spy) => spy.mock.calls))).not.toContain('github_pat');
  }, 60_000);

  it('a refused token, a missing repository or a moved one is stored as a reason, and what was read before stays', async () => {
    await linked();
    await syncRepository(t.db, t.workspaceId, appId, fakeGitHub({'package-lock.json': LOCK}).send);
    for (const [status, reason] of [[401, /refused the token/], [404, /not found/], [301, /moved/]] as const) {
      expect(await syncRepository(t.db, t.workspaceId, appId, fakeGitHub({}, {status}).send)).toMatchObject({isOk: false, error: expect.stringMatching(reason)});
    }
    expect(await t.db.select({name: appDependencies.name}).from(appDependencies)).toEqual([{name: 'react'}]);
    const [repo] = await t.db.select().from(appRepositories);
    expect(repo.defaultBranch).toBe('main');
  }, 60_000);

  it('an owner or repository name that could steer the URL is refused before any call', async () => {
    const credential = await addCredential(t.db, t.workspaceId, {label: 'Token', token: TOKEN}, ACTOR);
    for (const name of ['../../user', 'portal?x=1', 'a b']) {
      await expect(linkRepository(t.db, t.workspaceId, appId, {owner: 'octo-org', name, credentialId: credential.id})).rejects.toThrow(/GitHub account and repository/);
    }
  }, 60_000);
});
