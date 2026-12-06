import {randomBytes} from 'node:crypto';
import {eq, sql} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {ACTOR_SYSTEM_NAME, APP_KIND, AUDIT_ACTION, CHECK_READ_STATUS, CODE_LINK_MAX_TOKENS, CODE_LINK_RETRY_DAYS, GITHUB_API_URL, MANIFEST_FILES, MS_PER_DAY, PLAN, SOURCE_PROVIDER} from '@/lib/constants';
import {newId} from '@/lib/db/ids';
import {appDependencies, appRepositories, apps, auditEvents, sourceCredentials, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {DeadlinePassedError} from '@/lib/source-read';
import {OPERATOR_ACTOR} from './actor';
import {archiveApp, createApp, updateApp} from './apps';
import {checkNow} from './check-now';
import {createPerson} from './people';
import {setWorkspacePlan} from './plans';
import {addCredential, linkCodeLinkAfterSave, linkRepository, listCredentials, listWorkspaceIdsBySourceStaleness, revokeCredential, rotateCredential, syncAllRepositories, syncRepository} from './source-sync';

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
    ]);
    expect(github.calls.every((call) => call.headers.authorization === `Bearer ${TOKEN}`)).toBe(true);
    expect(MANIFEST_FILES).toEqual(['package-lock.json', 'pnpm-lock.yaml', 'package.json']);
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
    expect(onlyPackage.calls.map((call) => call.url.split('/contents/')[1] ?? 'metadata')).toEqual(['metadata', 'package.json?ref=main', 'package-lock.json?ref=main', 'pnpm-lock.yaml?ref=main']);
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

/** [143] A fake GitHub that answers a repository only to the tokens allowed to read it (404 to any other, as GitHub does); every call is recorded. */
function fakeCodeLinkHost(readers: Record<string, string[]>) {
  const calls: {path: string; token: string}[] = [];
  const send = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const path = String(input).replace(GITHUB_API_URL, '');
    const token = String((init?.headers as Record<string, string>).authorization).replace('Bearer ', '');
    calls.push({path, token});
    const [, owner, name, rest] = /^\/repos\/([^/]+)\/([^/]+)(.*)$/.exec(path) ?? [];
    if (!(readers[`${owner}/${name}`.toLowerCase()] ?? []).includes(token)) return new Response('{"message":"Not Found"}', {status: 404});
    if (rest === '') return Response.json({default_branch: 'main', pushed_at: '2026-12-01T10:00:00Z', archived: false});
    return rest === '/contents/package-lock.json?ref=main' ? new Response(LOCK) : new Response('{"message":"Not Found"}', {status: 404});
  });
  return {send: send as unknown as typeof fetch, calls, metadataCalls: () => calls.filter((call) => !call.path.includes('/contents/'))};
}

/** [143] Calls a read of the fake host takes: the metadata, package.json, then each lockfile ([132]). */
const READ_CALLS = 4;

/** [143] A daily call with room for this many calls to the code host: the next one is past its deadline. */
function callWithRoomFor(calls: number, send: typeof fetch): typeof fetch {
  let room = calls;
  return (input, init) => (room-- > 0 ? send(input, init) : Promise.reject(new DeadlinePassedError()));
}

describe('[143] each Code link a connected token can read is linked and read, with no linking by hand', () => {
  const HARBOUR_URL = 'https://github.com/harbour-digital/harbour-bookings';
  const HARBOUR_TOKEN = 'github_pat_11FICTIONAL2222222222_harbourreadonly';
  const OTHER_TOKEN = 'github_pat_11FICTIONAL3333333333_otherorgreadonly';
  let t: TestDb;
  let ownerId: string;

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    t = await createTestDb();
    await setWorkspacePlan(t.db, t.workspaceId, PLAN.paid, OPERATOR_ACTOR);
    ownerId = (await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'})).id;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const newApp = async (name: string, repositoryUrl: string | null) => (await createApp(t.db, t.workspaceId, {name, kind: APP_KIND.inHouse, ownerId, repositoryUrl})).id;
  const token = (label: string, value: string, organization?: string) => addCredential(t.db, t.workspaceId, {label, token: value, organization}, ACTOR);
  const links = () => t.db.select({appId: appRepositories.appId, owner: appRepositories.owner, name: appRepositories.name, credentialId: appRepositories.credentialId}).from(appRepositories);
  const history = () =>
    t.db.select({appId: auditEvents.appId, actor: auditEvents.actor, from: auditEvents.fromValue, to: auditEvents.toValue, note: auditEvents.note}).from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.repositoryLinked));
  /** Another workspace, Fabrikam, with one repository read just now. */
  const otherWorkspaceReadNow = async () => {
    const other = newId();
    await t.db.insert(workspaces).values({id: other, name: 'Fabrikam', slug: 'fabrikam'});
    const otherToken = await addCredential(t.db, other, {label: 'Fabrikam', token: OTHER_TOKEN}, ACTOR);
    const otherOwner = (await createPerson(t.db, other, {name: 'Quinn Owner', email: 'quinn@example.test'})).id;
    const otherApp = (await createApp(t.db, other, {name: 'Fabrikam Drive', kind: APP_KIND.inHouse, ownerId: otherOwner, repositoryUrl: null})).id;
    await linkRepository(t.db, other, otherApp, {owner: 'fabrikam', name: 'drive', credentialId: otherToken.id});
    await syncAllRepositories(t.db, other, fakeCodeLinkHost({'fabrikam/drive': [OTHER_TOKEN]}).send);
    return other;
  };
  /** The daily sources sync's order of this test's workspace and `other`. */
  const dailyOrder = async (other: string) => (await listWorkspaceIdsBySourceStaleness(t.db)).filter((id) => id === t.workspaceId || id === other);

  it('AC1: the daily read links an application to the repository in its Code link with a token that can read it, its organisation\'s token first, records it in history like a link by hand, and reads it', async () => {
    const appId = await newApp('Harbour Bookings', HARBOUR_URL);
    await token('Any repository', OTHER_TOKEN);
    const harbour = await token('Harbour Digital', HARBOUR_TOKEN, 'harbour-digital');
    const host = fakeCodeLinkHost({'harbour-digital/harbour-bookings': [OTHER_TOKEN, HARBOUR_TOKEN]});

    expect(await syncAllRepositories(t.db, t.workspaceId, host.send)).toEqual({synced: 1, failed: 0, notRead: 0});
    expect(host.metadataCalls()[0]).toEqual({path: '/repos/harbour-digital/harbour-bookings', token: HARBOUR_TOKEN});
    expect(await links()).toEqual([{appId, owner: 'harbour-digital', name: 'harbour-bookings', credentialId: harbour.id}]);
    expect(await history()).toEqual([{appId, actor: ACTOR_SYSTEM_NAME, from: null, to: SOURCE_PROVIDER.github, note: 'GitHub'}]);
    expect(await t.db.select({name: appDependencies.name, version: appDependencies.currentVersion}).from(appDependencies)).toEqual([{name: 'react', version: '19.1.0'}]);
  }, 60_000);

  it('AC2: a Code link naming another repository wins once a token can read it; until then the repository linked before stays and is still read', async () => {
    const appId = await newApp('Harbour Bookings', HARBOUR_URL);
    const portal = await token('Portal', TOKEN);
    await linkRepository(t.db, t.workspaceId, appId, {owner: 'octo-org', name: 'portal', credentialId: portal.id});
    const before = fakeCodeLinkHost({'octo-org/portal': [TOKEN]});

    expect(await syncAllRepositories(t.db, t.workspaceId, before.send)).toEqual({synced: 1, failed: 0, notRead: 0});
    expect(await links()).toEqual([{appId, owner: 'octo-org', name: 'portal', credentialId: portal.id}]);
    expect(await history()).toEqual([]);

    const harbour = await token('Harbour Digital', HARBOUR_TOKEN, 'harbour-digital');
    // The Code link's repository is linked in place of the one before, then read.
    expect(await syncAllRepositories(t.db, t.workspaceId, fakeCodeLinkHost({'octo-org/portal': [TOKEN], 'harbour-digital/harbour-bookings': [HARBOUR_TOKEN]}).send)).toEqual({synced: 1, failed: 0, notRead: 0});
    expect(await links()).toEqual([{appId, owner: 'harbour-digital', name: 'harbour-bookings', credentialId: harbour.id}]);
    expect(await history()).toEqual([{appId, actor: ACTOR_SYSTEM_NAME, from: null, to: SOURCE_PROVIDER.github, note: 'GitHub, in place of the repository linked before'}]);
  }, 60_000);

  it('AC7: an application linked before, with no Code link, keeps its link and is still read', async () => {
    const appId = await newApp('Northwind Portal', null);
    const portal = await token('Portal', TOKEN);
    await linkRepository(t.db, t.workspaceId, appId, {owner: 'octo-org', name: 'portal', credentialId: portal.id});
    const host = fakeCodeLinkHost({'octo-org/portal': [TOKEN]});

    expect(await syncAllRepositories(t.db, t.workspaceId, host.send)).toEqual({synced: 1, failed: 0, notRead: 0});
    expect(await links()).toEqual([{appId, owner: 'octo-org', name: 'portal', credentialId: portal.id}]);
    expect(await history()).toEqual([]);
    expect(host.metadataCalls()).toEqual([{path: '/repos/octo-org/portal', token: TOKEN}]);
  }, 60_000);

  it('a save tries the tokens only when it can change something: a Code link changed, or no repository linked yet; a save that leaves the Code link of a linked application as it was makes no call', async () => {
    const appId = await newApp('Harbour Bookings', HARBOUR_URL);
    const portal = await token('Portal', TOKEN);
    await linkRepository(t.db, t.workspaceId, appId, {owner: 'octo-org', name: 'portal', credentialId: portal.id});
    const host = fakeCodeLinkHost({'octo-org/portal': [TOKEN]});

    // An edit of its name only: the Code link is what it was.
    await linkCodeLinkAfterSave(t.db, t.workspaceId, appId, HARBOUR_URL, host.send);
    expect(host.calls).toEqual([]);

    await linkCodeLinkAfterSave(t.db, t.workspaceId, appId, 'https://github.com/octo-org/portal', host.send);
    expect(host.calls).toEqual([{path: '/repos/harbour-digital/harbour-bookings', token: TOKEN}]);

    const wiki = 'https://github.com/harbour-digital/harbour-wiki';
    await linkCodeLinkAfterSave(t.db, t.workspaceId, await newApp('Harbour Wiki', wiki), wiki, host.send);
    expect(host.calls.map((call) => call.path)).toEqual(['/repos/harbour-digital/harbour-bookings', '/repos/harbour-digital/harbour-wiki']);
  }, 60_000);

  it('security: only the workspace\'s own tokens are tried, and a Code link on another host or with a name that could steer the URL calls nothing', async () => {
    const theirs = newId();
    await t.db.insert(workspaces).values({id: theirs, name: 'Fabrikam', slug: 'fabrikam'});
    await addCredential(t.db, theirs, {label: 'Fabrikam token', token: HARBOUR_TOKEN, organization: 'harbour-digital'}, ACTOR);
    await newApp('Harbour Bookings', HARBOUR_URL);
    await newApp('Harbour Wiki', 'https://gitlab.com/harbour-digital/harbour-wiki');
    await newApp('Harbour Admin', 'https://github.com/harbour-digital/harbour-admin%3Fper_page=1');
    await token('Any repository', OTHER_TOKEN);
    const host = fakeCodeLinkHost({'harbour-digital/harbour-bookings': [HARBOUR_TOKEN], 'harbour-digital/harbour-admin': [OTHER_TOKEN]});

    expect(await syncAllRepositories(t.db, t.workspaceId, host.send)).toEqual({synced: 0, failed: 0, notRead: 0});
    expect(host.calls).toEqual([{path: '/repos/harbour-digital/harbour-bookings', token: OTHER_TOKEN}]);
    expect(await links()).toEqual([]);
  }, 60_000);

  it('edge: at most five tokens are tried for a Code link, and an archived application is never linked', async () => {
    await newApp('Harbour Bookings', HARBOUR_URL);
    const retired = await newApp('Harbour Legacy', 'https://github.com/harbour-digital/harbour-legacy');
    await archiveApp(t.db, t.workspaceId, retired);
    for (const n of [1, 2, 3, 4, 5, 6]) {
      await token(`Token ${n}`, `github_pat_11FICTIONAL${n}${n}${n}${n}${n}${n}${n}${n}${n}${n}_cannotreadanything`);
    }
    const host = fakeCodeLinkHost({'harbour-digital/harbour-legacy': [OTHER_TOKEN]});

    await syncAllRepositories(t.db, t.workspaceId, host.send);
    expect(host.calls.map((call) => call.path)).toEqual(Array(CODE_LINK_MAX_TOKENS).fill('/repos/harbour-digital/harbour-bookings'));
    expect(await links()).toEqual([]);
  }, 60_000);

  it('edge: a link to the Code link\'s repository (in any case) is kept, but one whose token was revoked is moved to a token that can read it', async () => {
    const appId = await newApp('Harbour Bookings', 'https://github.com/Harbour-Digital/Harbour-Bookings.git');
    const first = await token('Harbour Digital', HARBOUR_TOKEN, 'harbour-digital');
    await linkRepository(t.db, t.workspaceId, appId, {owner: 'harbour-digital', name: 'harbour-bookings', credentialId: first.id});
    const host = fakeCodeLinkHost({'harbour-digital/harbour-bookings': [HARBOUR_TOKEN, OTHER_TOKEN]});
    await syncAllRepositories(t.db, t.workspaceId, host.send);
    expect(await history()).toEqual([]);

    await revokeCredential(t.db, t.workspaceId, first.id, ACTOR);
    const second = await token('Any repository', OTHER_TOKEN);
    // It is moved to the token that can read it, then read.
    expect(await syncAllRepositories(t.db, t.workspaceId, host.send)).toEqual({synced: 1, failed: 0, notRead: 0});
    expect(await links()).toEqual([{appId, owner: 'Harbour-Digital', name: 'Harbour-Bookings', credentialId: second.id}]);
    expect((await history()).map((event) => event.note)).toEqual(['GitHub, linked again with another token']);
  }, 60_000);

  it('[143] review: a token stored before CREDENTIALS_KEY changed cannot be opened, so it is passed over: the daily read and Check now carry on, and a token that can read links and reads', async () => {
    await token('Before the key changed', OTHER_TOKEN);
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    const portal = await token('Added again', TOKEN);
    const portalApp = await newApp('Northwind Portal', null);
    await linkRepository(t.db, t.workspaceId, portalApp, {owner: 'octo-org', name: 'portal', credentialId: portal.id});
    const appId = await newApp('Harbour Bookings', HARBOUR_URL);
    const host = fakeCodeLinkHost({'octo-org/portal': [TOKEN], 'harbour-digital/harbour-bookings': [TOKEN], 'harbour-digital/harbour-wiki': [TOKEN]});

    expect(await syncAllRepositories(t.db, t.workspaceId, host.send)).toEqual({synced: 2, failed: 0, notRead: 0});
    expect((await links()).map((link) => link.appId).sort()).toEqual([portalApp, appId].sort());

    // Check now's package check asks the registries, which answer nothing here.
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, {status: 503})));
    const wiki = await newApp('Harbour Wiki', 'https://github.com/harbour-digital/harbour-wiki');
    expect((await checkNow(t.db, t.workspaceId, wiki, host.send)).read).toMatchObject({status: CHECK_READ_STATUS.read, repository: 'harbour-digital/harbour-wiki'});
  }, 60_000);

  it('[143] review: a link is made only while the Code link still names the repository: one changed or removed while the code host was read links nothing', async () => {
    await token('Harbour Digital', HARBOUR_TOKEN, 'harbour-digital');
    const changed = await newApp('Harbour Bookings', HARBOUR_URL);
    const removed = await newApp('Harbour Admin', 'https://github.com/harbour-digital/harbour-admin');
    const host = fakeCodeLinkHost({'harbour-digital/harbour-bookings': [HARBOUR_TOKEN], 'harbour-digital/harbour-admin': [HARBOUR_TOKEN]});
    let answer!: () => void;
    const githubAnswers = new Promise<void>((resolve) => (answer = resolve));
    const slow = vi.fn(async (input: string | URL, init?: RequestInit) => {
      await githubAnswers;
      return host.send(input, init);
    });

    // Each save's follow-up is still waiting on GitHub when the Code link is changed, or taken out.
    const followUps = [linkCodeLinkAfterSave(t.db, t.workspaceId, changed, null, slow as unknown as typeof fetch), linkCodeLinkAfterSave(t.db, t.workspaceId, removed, null, slow as unknown as typeof fetch)];
    await vi.waitFor(() => expect(slow).toHaveBeenCalledTimes(2));
    await updateApp(t.db, t.workspaceId, changed, {repositoryUrl: 'https://github.com/harbour-digital/harbour-wiki'}, undefined, ACTOR);
    await updateApp(t.db, t.workspaceId, removed, {repositoryUrl: null}, undefined, ACTOR);
    answer();
    await Promise.all(followUps);

    expect(await links()).toEqual([]);
    expect(await history()).toEqual([]);
  }, 60_000);

  it('[143] review: the daily read links Code links first, the one never tried first, then reads the linked repositories with the time left, so each Code link gets its turn and the reads continue where they stopped', async () => {
    const portal = await token('Portal', TOKEN);
    const portalApp = await newApp('Northwind Portal', null);
    await linkRepository(t.db, t.workspaceId, portalApp, {owner: 'octo-org', name: 'portal', credentialId: portal.id});
    for (const n of [1, 2, 3]) {
      await newApp(`Harbour Legacy ${n}`, `https://github.com/harbour-digital/harbour-legacy-${n}`);
    }
    const host = fakeCodeLinkHost({'octo-org/portal': [TOKEN]});

    const runs = [];
    for (const send of [callWithRoomFor(1, host.send), callWithRoomFor(1, host.send), callWithRoomFor(1, host.send), callWithRoomFor(READ_CALLS, host.send)]) {
      runs.push(await syncAllRepositories(t.db, t.workspaceId, send));
    }

    // Each of the first three calls tries one Code link and has no time left to read: the Code links never tried that it
    // leaves, and the read, count as not read. The fourth has none left to try, and reads.
    expect(runs).toEqual([
      {synced: 0, failed: 0, notRead: 3},
      {synced: 0, failed: 0, notRead: 2},
      {synced: 0, failed: 0, notRead: 1},
      {synced: 1, failed: 0, notRead: 0},
    ]);
    expect(host.calls.map((call) => call.path).filter((path) => path.includes('legacy'))).toEqual([1, 2, 3].map((n) => `/repos/harbour-digital/harbour-legacy-${n}`));
  }, 60_000);

  it("[143] review: a link made meanwhile (by Check now) is kept: a save's follow-up still reading links nothing more, so history has one link and Check now's read stays", async () => {
    await token('Harbour Digital', HARBOUR_TOKEN, 'harbour-digital');
    const appId = await newApp('Harbour Bookings', HARBOUR_URL);
    const host = fakeCodeLinkHost({'harbour-digital/harbour-bookings': [HARBOUR_TOKEN]});
    let answer!: () => void;
    const githubAnswers = new Promise<void>((resolve) => (answer = resolve));
    const slow = vi.fn(async (input: string | URL, init?: RequestInit) => {
      await githubAnswers;
      return host.send(input, init);
    });

    // The create's follow-up is still waiting on GitHub when Check now links the Code link and reads it.
    const followUp = linkCodeLinkAfterSave(t.db, t.workspaceId, appId, null, slow as unknown as typeof fetch);
    await vi.waitFor(() => expect(slow).toHaveBeenCalled());
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, {status: 503})));
    expect((await checkNow(t.db, t.workspaceId, appId, host.send)).read).toMatchObject({status: CHECK_READ_STATUS.read});
    answer();
    await followUp;

    expect(await history()).toHaveLength(1);
    expect(await t.db.select({manifestFile: appRepositories.manifestFile, isRead: sql<boolean>`${appRepositories.syncedAt} is not null`}).from(appRepositories)).toEqual([{manifestFile: 'package-lock.json', isRead: true}]);
  }, 60_000);

  it('[143] review: an attempt the deadline cut short goes to the back, so a slow Code link never keeps first place, and a Code link never tried that the deadline left counts as not read', async () => {
    await token('Harbour Digital', HARBOUR_TOKEN, 'harbour-digital');
    await token('Any repository', OTHER_TOKEN);
    await newApp('Harbour Monorepo', 'https://github.com/harbour-digital/harbour-monorepo');
    const bookings = await newApp('Harbour Bookings', HARBOUR_URL);
    const host = fakeCodeLinkHost({'harbour-digital/harbour-bookings': [HARBOUR_TOKEN]});

    // Room for one call: the monorepo's first token is tried, and the deadline stops its second; Harbour Bookings, never
    // tried, is not reached.
    expect(await syncAllRepositories(t.db, t.workspaceId, callWithRoomFor(1, host.send))).toEqual({synced: 0, failed: 0, notRead: 1});
    // Room for a read: Harbour Bookings goes first now and is linked; its read is left for the next call, and the
    // monorepo, tried already, has had its turn.
    expect(await syncAllRepositories(t.db, t.workspaceId, callWithRoomFor(READ_CALLS, host.send))).toEqual({synced: 0, failed: 0, notRead: 1});
    expect((await links()).map((link) => link.appId)).toEqual([bookings]);
  }, 60_000);

  it('[143] review: in the daily job, a workspace whose only work is a Code link never tried goes before one read just now', async () => {
    const other = await otherWorkspaceReadNow();
    await token('Harbour Digital', HARBOUR_TOKEN, 'harbour-digital');
    await newApp('Harbour Bookings', HARBOUR_URL);

    expect(await dailyOrder(other)).toEqual([t.workspaceId, other]);
  }, 60_000);

  it('[143] review: Code links already tried that no token can read neither count as not read nor keep their workspace first: a call that leaves them is done, and a workspace read since goes before', async () => {
    await token('Any repository', OTHER_TOKEN);
    for (const n of [1, 2, 3]) {
      await newApp(`Harbour Legacy ${n}`, `https://github.com/harbour-digital/harbour-legacy-${n}`);
    }
    const host = fakeCodeLinkHost({});
    // Each is tried once, with one call, and none can be linked.
    expect(await syncAllRepositories(t.db, t.workspaceId, host.send)).toEqual({synced: 0, failed: 0, notRead: 0});

    // Once their wait is over, room for one try: the two the deadline leaves were tried before, so nothing is left undone.
    await t.db.update(apps).set({codeLinkLastAttemptAt: new Date(Date.now() - CODE_LINK_RETRY_DAYS * MS_PER_DAY - 60_000)});
    expect(await syncAllRepositories(t.db, t.workspaceId, callWithRoomFor(1, host.send))).toEqual({synced: 0, failed: 0, notRead: 0});
    const other = await otherWorkspaceReadNow();
    expect(await dailyOrder(other)).toEqual([other, t.workspaceId]);
  }, 60_000);

  it('[143] review: a Code link the deadline stopped before its first call keeps its place: only a call sent counts as an attempt, so one never tried still goes first in the next call', async () => {
    const portal = await token('Any repository', TOKEN);
    const portalApp = await newApp('Northwind Portal', null);
    await linkRepository(t.db, t.workspaceId, portalApp, {owner: 'octo-org', name: 'portal', credentialId: portal.id});
    const bookings = await newApp('Harbour Bookings', HARBOUR_URL);
    await newApp('Harbour Legacy', 'https://github.com/harbour-digital/harbour-legacy');
    const host = fakeCodeLinkHost({'octo-org/portal': [TOKEN], 'harbour-digital/harbour-bookings': [TOKEN]});
    const codeLinkCalls = () => host.calls.map((call) => call.path).filter((path) => path.startsWith('/repos/harbour-digital/'));

    // The workspace is started as the call's deadline passes: the link step calls nothing, and nothing is read.
    expect(await syncAllRepositories(t.db, t.workspaceId, callWithRoomFor(0, host.send))).toEqual({synced: 0, failed: 0, notRead: 3});
    expect(codeLinkCalls()).toEqual([]);

    // Room for one Code link's link: Harbour Bookings, never tried and added first, is still first, and is linked.
    await syncAllRepositories(t.db, t.workspaceId, callWithRoomFor(READ_CALLS, host.send));
    expect(codeLinkCalls()[0]).toBe('/repos/harbour-digital/harbour-bookings');
    expect((await links()).map((link) => link.appId)).toContain(bookings);
  }, 60_000);

  it('[143] review: history says what a link from a Code link replaced: the same repository linked again with another token (its token revoked), or another repository', async () => {
    const revoked = await token('Harbour Digital', HARBOUR_TOKEN, 'harbour-digital');
    const bookings = await newApp('Harbour Bookings', HARBOUR_URL);
    await linkRepository(t.db, t.workspaceId, bookings, {owner: 'harbour-digital', name: 'harbour-bookings', credentialId: revoked.id});
    const wiki = await newApp('Harbour Wiki', 'https://github.com/harbour-digital/harbour-wiki');
    await linkRepository(t.db, t.workspaceId, wiki, {owner: 'harbour-digital', name: 'harbour-legacy', credentialId: revoked.id});
    await revokeCredential(t.db, t.workspaceId, revoked.id, ACTOR);
    await token('Any repository', OTHER_TOKEN);

    await syncAllRepositories(t.db, t.workspaceId, fakeCodeLinkHost({'harbour-digital/harbour-bookings': [OTHER_TOKEN], 'harbour-digital/harbour-wiki': [OTHER_TOKEN]}).send);
    expect(Object.fromEntries((await history()).map((event) => [event.appId, event.note]))).toEqual({
      [bookings]: 'GitHub, linked again with another token',
      [wiki]: 'GitHub, in place of the repository linked before',
    });
  }, 60_000);

  it('[143] review: the daily read tries a Code link no token could read again only after CODE_LINK_RETRY_DAYS, or once a token is connected since; Check now tries it at once', async () => {
    await token('Any repository', OTHER_TOKEN);
    const appId = await newApp('Harbour Bookings', HARBOUR_URL);
    const host = fakeCodeLinkHost({'harbour-digital/harbour-bookings': [HARBOUR_TOKEN]});
    const tries = () => host.metadataCalls().length;

    await syncAllRepositories(t.db, t.workspaceId, host.send);
    await syncAllRepositories(t.db, t.workspaceId, host.send);
    expect(tries(), 'tried once, not again the next night').toBe(1);

    await t.db.update(apps).set({codeLinkLastAttemptAt: new Date(Date.now() - CODE_LINK_RETRY_DAYS * MS_PER_DAY - 60_000)});
    await syncAllRepositories(t.db, t.workspaceId, host.send);
    expect(tries(), 'tried again once its wait is over').toBe(2);

    // Check now's package check asks the registries, which answer nothing here.
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, {status: 503})));
    await checkNow(t.db, t.workspaceId, appId, host.send);
    expect(tries(), 'Check now tries it at once').toBe(3);

    await token('Harbour Digital', HARBOUR_TOKEN, 'harbour-digital');
    expect(await syncAllRepositories(t.db, t.workspaceId, host.send)).toEqual({synced: 1, failed: 0, notRead: 0});
    expect((await links()).map((link) => link.appId)).toEqual([appId]);
  }, 60_000);
});
