import {randomBytes} from 'node:crypto';
import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, AUDIT_ACTION, DEPENDENCY_IMPORT_MAX_BYTES, GITHUB_API_URL, MANIFEST_READ_ORDER, SOURCE_PROVIDER} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import {appDependencies, appRepositories, auditEvents, sourceCredentials, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from './actor';
import {archiveApp, createApp} from './apps';
import {recordAppEvent} from './notice-actions';
import {createPerson} from './people';
import {addCredential, linkCodeLinksOnHost, linkRepository, revokeCredential, rotateCredential, syncAllRepositories, syncRepository} from './source-sync';

/** [143] Runs `meanwhile` (once) just before a linker takes the application's lock: what another linker commits while it waits. */
const appLock = vi.hoisted(() => ({meanwhile: null as null | ((tx: AppDatabase) => Promise<void>)}));
vi.mock('./app-scope', async (importOriginal) => {
  const real = await importOriginal<typeof import('./app-scope')>();
  return {
    ...real,
    lockActiveApp: async (tx: AppDatabase, workspaceId: string, appId: string) => {
      const meanwhile = appLock.meanwhile;
      appLock.meanwhile = null;
      await meanwhile?.(tx);
      return real.lockActiveApp(tx, workspaceId, appId);
    },
  };
});

/**
 * ADV42 (adversarial): read-only GitHub sync against a fake GitHub API. GitHub is never called; every token is
 * fictional. Expected values come from the acceptance criteria of [42], docs/api.md "GitHub sync ([42])" and the
 * doc comments in src/lib/services/source-sync.ts and src/lib/github.ts.
 */

const TOKEN = 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop';
const ACTOR = {name: 'Morgan Admin', keyId: null};
const LOCK = JSON.stringify({lockfileVersion: 3, packages: {'': {dependencies: {react: '^19.0.0'}}, 'node_modules/react': {version: '19.1.0'}}});

type Repo = {files: Record<string, string>; headers?: Record<string, string>; metadata?: Record<string, unknown>};

/** A fake GitHub holding several repositories; every call is recorded. Header values are checked like Node's fetch does. */
function fakeGitHub(repos: Record<string, Repo>) {
  const calls: string[] = [];
  const send = vi.fn(async (input: string | URL, init?: RequestInit) => {
    // Node's fetch builds its Headers first: a value it cannot send makes the call fail before anything leaves.
    new Headers(init?.headers);
    const url = String(input);
    calls.push(url.replace(GITHUB_API_URL, ''));
    const [, owner, name, rest] = /^\/repos\/([^/]+)\/([^/?]+)(.*)$/.exec(url.replace(GITHUB_API_URL, '')) ?? [];
    const repo = repos[`${owner}/${name}`];
    if (!repo) return new Response('{"message":"Not Found"}', {status: 404});
    if (rest === '') return Response.json({default_branch: 'main', pushed_at: '2026-11-27T10:00:00Z', archived: false, ...repo.metadata}, {headers: repo.headers});
    const file = /^\/contents\/([^?]+)\?ref=main$/.exec(rest)?.[1];
    return file && file in repo.files ? new Response(repo.files[file]) : new Response('{"message":"Not Found"}', {status: 404});
  });
  return {send: send as unknown as typeof fetch, calls};
}

describe('ADV42 GitHub sync (adversarial)', () => {
  let t: TestDb;
  let ownerId: string;

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    t = await createTestDb();
    ownerId = (await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'})).id;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const newApp = async (name: string) => (await createApp(t.db, t.workspaceId, {name, kind: APP_KIND.inHouse, ownerId})).id;
  const credential = async (token = TOKEN) => (await addCredential(t.db, t.workspaceId, {label: 'Read-only token', token}, ACTOR)).id;

  it('holds: a manifest that names a dependency with a NUL character is stored as a reason, and the daily job still syncs every other linked repository', async () => {
    const credentialId = await credential();
    const odd = await newApp('Odd Manifest App');
    const fine = await newApp('Northwind Portal');
    await linkRepository(t.db, t.workspaceId, odd, {owner: 'octo-org', name: 'odd', credentialId});
    await linkRepository(t.db, t.workspaceId, fine, {owner: 'octo-org', name: 'portal', credentialId});
    // Any contributor to the linked repository controls this file. Suspicion: a 400 quoting the name (NUL included)
    // would fail to store as the reason. It holds: names with NUL are refused without quoting them (optionalText).
    const oddPackage = JSON.stringify({dependencies: {'Left-pad\u0000': '1.0.0', 'left-pad\u0000': '1.0.0'}});
    const github = fakeGitHub({'octo-org/odd': {files: {'package.json': oddPackage}}, 'octo-org/portal': {files: {'package-lock.json': LOCK}}});

    const outcome = await syncAllRepositories(t.db, t.workspaceId, github.send).catch((error: unknown) => ({threw: (error as Error).message.slice(0, 120)}));

    // Contract: "A failed read keeps what was read before and says why"; the daily job "syncs every linked repository".
    expect(outcome).toEqual({synced: 1, failed: 1, notRead: 0});
    const [portal] = await t.db.select().from(appRepositories).where(eq(appRepositories.appId, fine));
    expect(portal.syncedAt).not.toBeNull();
    const [oddRow] = await t.db.select().from(appRepositories).where(eq(appRepositories.appId, odd));
    expect(oddRow.syncError).toMatch(/Invalid dependency name/);
  }, 60_000);

  it('holds: a manual sync of that repository answers a reason (isOk false), not an exception', async () => {
    const credentialId = await credential();
    const odd = await newApp('Odd Manifest App');
    await linkRepository(t.db, t.workspaceId, odd, {owner: 'octo-org', name: 'odd', credentialId});
    const oddPackage = JSON.stringify({dependencies: {'x\u0000': '1'.repeat(300)}});
    const github = fakeGitHub({'octo-org/odd': {files: {'package.json': oddPackage}}});

    const outcome = await syncRepository(t.db, t.workspaceId, odd, github.send).catch((error: unknown) => ({threw: (error as Error).name}));

    expect(outcome).toMatchObject({appId: odd, isOk: false});
  }, 60_000);

  it('ADV42-3 (REASONED, AC1 "Access is read-only"): a token GitHub reports as able to write and administer the repository is not accepted silently', async () => {
    const classic = 'ghp_FICTIONAL0123456789abcdefghijklmnopqr'; // secrets-scan: allow
    const credentialId = await credential(classic);
    const appId = await newApp('Northwind Portal');
    await linkRepository(t.db, t.workspaceId, appId, {owner: 'octo-org', name: 'portal', credentialId});
    // What GitHub answers for a classic token with write scopes: the scopes header, and the permissions it grants here.
    const github = fakeGitHub({
      'octo-org/portal': {
        files: {'package-lock.json': LOCK},
        headers: {'x-oauth-scopes': 'repo, delete_repo, admin:org, workflow'},
        metadata: {permissions: {admin: true, maintain: true, push: true, triage: true, pull: true}},
      },
    });

    const outcome = await syncRepository(t.db, t.workspaceId, appId, github.send);

    // Expected (a human must confirm): a token that can write is refused or flagged, so the access held stays read-only.
    expect(outcome.isOk).toBe(false);
    expect(outcome.error ?? '').toMatch(/read-only|write|scope|permission/i);
  }, 60_000);

  it('ADV42-4 (REASONED): a token that is not plain ASCII is refused when it is added, not stored and then failed as "GitHub did not answer in time"', async () => {
    // Pasted from a document that turned a hyphen into an en dash: 49 characters, no spaces.
    const pasted = 'github_pat_11FICTIONAL0000000000–abcdefghijklmnop';
    const added = await addCredential(t.db, t.workspaceId, {label: 'Pasted token', token: pasted}, ACTOR).then(
      () => 'stored',
      (error: unknown) => (error as Error).name,
    );
    const appId = await newApp('Northwind Portal');
    const github = fakeGitHub({'octo-org/portal': {files: {'package-lock.json': LOCK}}});
    let reason: string | null = null;
    if (added === 'stored') {
      const [row] = await t.db.select({id: sourceCredentials.id}).from(sourceCredentials);
      await linkRepository(t.db, t.workspaceId, appId, {owner: 'octo-org', name: 'portal', credentialId: row.id});
      reason = (await syncRepository(t.db, t.workspaceId, appId, github.send)).error;
    }

    expect({added, reason, calls: github.calls.length}).toEqual({added: 'ValidationError', reason: null, calls: 0});
  }, 60_000);

  it('ADV42-5 (REASONED): an archived application is not read from GitHub on demand (the daily job and linking both skip archived applications)', async () => {
    const credentialId = await credential();
    const appId = await newApp('Northwind Portal');
    await linkRepository(t.db, t.workspaceId, appId, {owner: 'octo-org', name: 'portal', credentialId});
    await archiveApp(t.db, t.workspaceId, appId, ACTOR);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const github = fakeGitHub({'octo-org/portal': {files: {'package-lock.json': LOCK}}});

    const outcome = await syncRepository(t.db, t.workspaceId, appId, github.send).catch((error: unknown) => ({threw: (error as Error).name}));

    expect({calls: github.calls, logged: errors.mock.calls.length}).toEqual({calls: [], logged: 0});
    expect(outcome).not.toMatchObject({error: 'The sync failed (NotFoundError)'});
  }, 60_000);

  it('ADV42-10: a label or token holding a NUL character is a 400 (ValidationError), not a database failure', async () => {
    // The repo's own rule (src/lib/services/validation.ts optionalText): "Postgres text cannot hold a NUL character;
    // refuse it here rather than fail in the DB." The token's last four characters are stored as the hint.
    const outcomes: string[] = [];
    for (const input of [{label: 'Read-only\u0000', token: TOKEN}, {label: 'Read-only', token: `${TOKEN}\u0000`}]) {
      outcomes.push(await addCredential(t.db, t.workspaceId, input, ACTOR).then(() => 'stored', (error: unknown) => (error as Error).name));
    }
    expect(outcomes).toEqual(['ValidationError', 'ValidationError']);
  }, 60_000);

  // ---- hunted, expected to hold ----

  it('holds: a manifest over the import limit is refused unread, and what was read before stays', async () => {
    const credentialId = await credential();
    const appId = await newApp('Northwind Portal');
    await linkRepository(t.db, t.workspaceId, appId, {owner: 'octo-org', name: 'portal', credentialId});
    await syncRepository(t.db, t.workspaceId, appId, fakeGitHub({'octo-org/portal': {files: {'package-lock.json': LOCK}}}).send);
    const huge = `{"dependencies":{"a":"1.0.0"},"pad":"${'x'.repeat(DEPENDENCY_IMPORT_MAX_BYTES)}"}`;
    const outcome = await syncRepository(t.db, t.workspaceId, appId, fakeGitHub({'octo-org/portal': {files: {'package-lock.json': huge}}}).send);
    expect(outcome).toMatchObject({isOk: false, error: expect.stringMatching(/larger than the import limit/)});
    expect(await t.db.select({name: appDependencies.name}).from(appDependencies)).toEqual([{name: 'react'}]);
  }, 60_000);

  it('holds: JSON that is not a package file, and a lockfile with no packages section, keep the dependencies and store a reason', async () => {
    const credentialId = await credential();
    const appId = await newApp('Northwind Portal');
    await linkRepository(t.db, t.workspaceId, appId, {owner: 'octo-org', name: 'portal', credentialId});
    await syncRepository(t.db, t.workspaceId, appId, fakeGitHub({'octo-org/portal': {files: {'package-lock.json': LOCK}}}).send);
    for (const text of ['[]', '{"name":"portal"}', '{"lockfileVersion":1,"dependencies":{}}', 'not json', '']) {
      const outcome = await syncRepository(t.db, t.workspaceId, appId, fakeGitHub({'octo-org/portal': {files: {'package-lock.json': text}}}).send);
      expect(outcome.isOk).toBe(false);
    }
    expect(await t.db.select({name: appDependencies.name}).from(appDependencies)).toEqual([{name: 'react'}]);
  }, 60_000);

  it('holds: a default branch from GitHub that holds a path or query is sent only as the encoded ref value', async () => {
    const credentialId = await credential();
    const appId = await newApp('Northwind Portal');
    await linkRepository(t.db, t.workspaceId, appId, {owner: 'octo-org', name: 'portal', credentialId});
    const github = fakeGitHub({'octo-org/portal': {files: {}, metadata: {default_branch: '../../../user/repos?x=1&ref=evil#frag'}}});
    await syncRepository(t.db, t.workspaceId, appId, github.send);
    expect(github.calls.filter((call) => call.includes('/contents/'))).toEqual(
      MANIFEST_READ_ORDER.map((file) => `/repos/octo-org/portal/contents/${file}?ref=${encodeURIComponent('../../../user/repos?x=1&ref=evil#frag')}`),
    );
  }, 60_000);

  it('holds: another workspace’s token cannot be linked, and a revoked token is wiped and never sent again', async () => {
    const otherWorkspace = newId();
    await t.db.insert(workspaces).values({id: otherWorkspace, name: 'Other', slug: `other-${otherWorkspace}`});
    const theirs = await addCredential(t.db, otherWorkspace, {label: 'Theirs', token: TOKEN}, ACTOR);
    const appId = await newApp('Northwind Portal');
    await expect(linkRepository(t.db, t.workspaceId, appId, {owner: 'octo-org', name: 'portal', credentialId: theirs.id})).rejects.toThrow(/Token not found/);

    const credentialId = await credential();
    await linkRepository(t.db, t.workspaceId, appId, {owner: 'octo-org', name: 'portal', credentialId});
    await revokeCredential(t.db, t.workspaceId, credentialId, ACTOR);
    const [row] = await t.db.select().from(sourceCredentials).where(eq(sourceCredentials.id, credentialId));
    expect({c: row.secretCiphertext, iv: row.secretIv, tag: row.secretTag}).toEqual({c: '', iv: '', tag: ''});
    await expect(rotateCredential(t.db, t.workspaceId, credentialId, {token: TOKEN}, ACTOR)).rejects.toThrow(/revoked/);
    await expect(linkRepository(t.db, t.workspaceId, appId, {owner: 'octo-org', name: 'portal', credentialId})).rejects.toThrow(/revoked/);
    const github = fakeGitHub({'octo-org/portal': {files: {'package-lock.json': LOCK}}});
    expect(await syncAllRepositories(t.db, t.workspaceId, github.send)).toEqual({synced: 0, failed: 1, notRead: 0});
    expect(github.calls).toEqual([]);
  }, 60_000);

  it('holds: a token sealed under an old CREDENTIALS_KEY fails by name only, never quoting the token or the key', async () => {
    const credentialId = await credential();
    const appId = await newApp('Northwind Portal');
    await linkRepository(t.db, t.workspaceId, appId, {owner: 'octo-org', name: 'portal', credentialId});
    const newKey = randomBytes(32).toString('base64');
    vi.stubEnv('CREDENTIALS_KEY', newKey);
    const logs = [vi.spyOn(console, 'error').mockImplementation(() => undefined), vi.spyOn(console, 'log'), vi.spyOn(console, 'warn')];
    const github = fakeGitHub({'octo-org/portal': {files: {'package-lock.json': LOCK}}});
    const outcome = await syncRepository(t.db, t.workspaceId, appId, github.send);
    expect(outcome).toMatchObject({isOk: false});
    expect(github.calls).toEqual([]);
    const said = JSON.stringify([outcome, logs.flatMap((spy) => spy.mock.calls)]);
    expect(said).not.toContain(TOKEN.slice(0, 20));
    expect(said).not.toContain(newKey);
  }, 60_000);
});

describe('[143] linking a Code link (adversarial)', () => {
  let t: TestDb;
  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    t = await createTestDb();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    appLock.meanwhile = null;
  });

  it('a link another linker commits while this one waits on the application lock (none before) is kept: no second link, no second history event, its token stays', async () => {
    const ownerId = (await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'})).id;
    const appId = (await createApp(t.db, t.workspaceId, {name: 'Portal', kind: APP_KIND.inHouse, ownerId, repositoryUrl: 'https://github.com/octo-org/portal'})).id;
    const first = await addCredential(t.db, t.workspaceId, {label: 'First', token: TOKEN}, ACTOR);
    await addCredential(t.db, t.workspaceId, {label: 'Octo', token: 'github_pat_11FICTIONAL2222222222_octoreadonlytoken', organization: 'octo-org'}, ACTOR);
    appLock.meanwhile = async (tx) => {
      await linkRepository(tx, t.workspaceId, appId, {owner: 'octo-org', name: 'portal', credentialId: first.id});
      await recordAppEvent(tx, t.workspaceId, appId, {action: AUDIT_ACTION.repositoryLinked, actor: SYSTEM_ACTOR, fromValue: null, toValue: SOURCE_PROVIDER.github, note: 'GitHub'});
    };

    await linkCodeLinksOnHost(t.db, t.workspaceId, SOURCE_PROVIDER.github, fakeGitHub({'octo-org/portal': {files: {'package-lock.json': LOCK}}}).send);

    expect(await t.db.select({id: auditEvents.id}).from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.repositoryLinked))).toHaveLength(1);
    expect(await t.db.select({credentialId: appRepositories.credentialId}).from(appRepositories)).toEqual([{credentialId: first.id}]);
  }, 60_000);
});
