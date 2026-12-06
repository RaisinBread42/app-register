import {randomBytes} from 'node:crypto';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, APPLICATIONS_REGISTER_SCOPES, AZURE_DEVOPS_URL, DISCOVERY_MAX_REPOSITORIES, ENV, GITHUB_API_URL, HTTP_METHOD, MEMBER_ROLE, SOURCE_PROVIDER} from '@/lib/constants';
import {callApi as callApiOnce, fetchFromRoutes, type RequestOptions} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {auditEvents, discoveredRepositories, proposals, sourceCredentials, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {signIn} from '@/lib/services/sessions';
import {fakeCodeHosts, type FakeRepository} from '@/lib/services/test/fake-code-hosts';
import {addUser, createFirstAdmin} from '@/lib/services/users';
import {repositoryChoiceItems, repositoryListNote, repositoryNameHints, repositoryToLink} from '@/lib/ui/app-detail';
import {listRepositoryChoicesAction} from '@/app/(register)/actions';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));
vi.mock('next/cache', () => ({revalidatePath: vi.fn()}));
/** The UI sends the session token from its cookie; here the "cookie" carries the signed-in Admin's token. */
let cookieToken = '';
vi.mock('next/headers', () => ({cookies: async () => ({get: () => ({value: cookieToken}), set: vi.fn(), delete: vi.fn()})}));

/**
 * [113] The Repository field on an application's Dependencies tab offers the repositories the chosen token can see:
 * [84]'s list, read through the route (PGlite) and the UI's server action, against fake code hosts. Answers are checked
 * against the OpenAPI spec. Fictional organisations, repositories and tokens only.
 */

const APP_URL = 'http://register.test';
const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const GITHUB_TOKEN = 'github_pat_fictional_0123456789abcdef';
const AZURE_TOKEN = 'fictionalazuredevopspat0123456789wxyz';

const HARBOUR: FakeRepository[] = [
  {name: 'harbour-bookings', dependencies: {react: '^19.0.0'}},
  {name: 'old-website-2019', archived: true},
  {name: 'crew-rota', dependencies: {express: '^5.0.0'}},
];
const many = (count: number): FakeRepository[] => Array.from({length: count}, (_, index) => ({name: `service-${String(index).padStart(3, '0')}`}));

/** Every POST carries a fresh Idempotency-Key. */
const callApi = (token: string, method: string, url: string, options: RequestOptions = {}) =>
  callApiOnce(token, method, url, {...options, idempotencyKey: options.idempotencyKey ?? (method === HTTP_METHOD.post ? newId() : undefined)});
const signedOut = (method: string, url: string, body?: unknown) => callApi('', method, url, {body, key: null});

describe('[113] Pick the source repository from the ones the token can see', () => {
  let tokens: {admin: string; member: string; otherAdmin: string};
  let workspaceId: string;
  let codeHost = fakeCodeHosts(HARBOUR);

  /** The UI's calls reach the route handlers; the routes' outside calls reach the fake code hosts. */
  const routedFetch = (input: string | URL, init?: RequestInit) => (new URL(String(input)).origin === APP_URL ? fetchFromRoutes(String(input), init) : codeHost.send(input, init));

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    vi.stubEnv(ENV.appUrl, APP_URL);
    codeHost = fakeCodeHosts(HARBOUR);
    vi.stubGlobal('fetch', routedFetch);
    t = await createTestDb();
    workspaceId = (await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP)).workspaceId;
    await addUser(t.db, workspaceId, {name: 'Riley Member', email: 'riley@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    const other = newId();
    await t.db.insert(workspaces).values({id: other, name: 'Fabrikam', slug: 'fabrikam'});
    await addUser(t.db, other, {name: 'Quinn Admin', email: 'quinn@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    const token = async (email: string) => (await signIn(t.db, {email, password: PASSWORD})).token;
    tokens = {admin: await token('morgan@example.test'), member: await token('riley@example.test'), otherAdmin: await token('quinn@example.test')};
    cookieToken = tokens.admin;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const addToken = async (credential: Record<string, string>) => (await callApi(tokens.admin, HTTP_METHOD.post, '/api/settings/source-credentials', {body: credential})).body.credential.id as string;
  const gitHubToken = (organization?: string) => addToken({provider: SOURCE_PROVIDER.github, label: 'Harbour org', token: GITHUB_TOKEN, ...(organization ? {organization} : {})});
  const azureToken = (scope: Record<string, string> = {organization: 'contoso', project: 'Portal'}) =>
    addToken({provider: SOURCE_PROVIDER.azureDevOps, label: 'Contoso code read', token: AZURE_TOKEN, ...scope});
  const repositories = (credentialId: string, query = '', token = tokens.admin) => callApi(token, HTTP_METHOD.get, `/api/settings/source-credentials/${credentialId}/repositories${query}`);
  const codeHostPaths = () => codeHost.calls.map((call) => decodeURIComponent(new URL(call.url).pathname));
  const addApp = async () => {
    const owner = (await callApi(tokens.admin, HTTP_METHOD.post, '/api/people', {body: {name: 'Morgan Admin', email: 'morgan@example.test'}})).body.person.id as string;
    return (await callApi(tokens.admin, HTTP_METHOD.post, '/api/apps', {body: {name: 'Harbour Bookings', kind: APP_KIND.inHouse, ownerId: owner}})).body.app.id as string;
  };

  it('AC1: after an Admin picks a token, the field offers the repositories it can see by name, as owner/repository on GitHub and project/repository on Azure DevOps, archived ones marked', async () => {
    const gitHub = await repositories(await gitHubToken('harbour-digital'));
    expect(gitHub.status).toBe(200);
    expect(gitHub.body).toEqual({
      repositories: [
        {owner: 'harbour-digital', project: null, name: 'crew-rota', isArchived: false},
        {owner: 'harbour-digital', project: null, name: 'harbour-bookings', isArchived: false},
        {owner: 'harbour-digital', project: null, name: 'old-website-2019', isArchived: true},
      ],
      isCapped: false,
      total: null,
    });
    expect(repositoryChoiceItems(gitHub.body.repositories).map((item) => item.label)).toEqual(['harbour-digital/crew-rota', 'harbour-digital/harbour-bookings', 'harbour-digital/old-website-2019']);

    const azure = await repositories(await azureToken());
    const items = repositoryChoiceItems(azure.body.repositories);
    expect(items.map((item) => item.label)).toEqual(['Portal/crew-rota', 'Portal/harbour-bookings', 'Portal/old-website-2019']);
    expect(items.filter((item) => item.auxiliaryData.isArchived).map((item) => item.label)).toEqual(['Portal/old-website-2019']);
  }, 60_000);

  it('AC2: the list is read only when asked for, with one read-only call, and nothing of it is stored', async () => {
    const credentialId = await gitHubToken('harbour-digital');
    const appId = await addApp();
    // What the Dependencies tab loads reads nothing from the code host.
    await callApi(tokens.admin, HTTP_METHOD.get, `/api/apps/${appId}`);
    await callApi(tokens.admin, HTTP_METHOD.get, `/api/apps/${appId}/repository`);
    await callApi(tokens.admin, HTTP_METHOD.get, '/api/settings/source-credentials');
    expect(codeHost.calls).toEqual([]);
    const credentialsBefore = await t.db.select().from(sourceCredentials);
    const eventsBefore = await t.db.select().from(auditEvents);

    expect((await repositories(credentialId)).status).toBe(200);
    expect(codeHostPaths()).toEqual(['/orgs/harbour-digital/repos']);
    expect(vi.mocked(codeHost.send).mock.calls.every(([, init]) => (init?.method ?? HTTP_METHOD.get) === HTTP_METHOD.get)).toBe(true);
    expect(await t.db.select().from(sourceCredentials)).toEqual(credentialsBefore);
    expect(await t.db.select().from(auditEvents)).toEqual(eventsBefore);
    expect(await t.db.select().from(discoveredRepositories)).toEqual([]);
    expect(await t.db.select().from(proposals)).toEqual([]);
  }, 60_000);

  it('AC3: a token the code host refuses, a code host that is down, or a list past the cap says so, never "no repositories", and the typed name still links', async () => {
    const credentialId = await gitHubToken('harbour-digital');
    codeHost = fakeCodeHosts(HARBOUR, {listStatus: 401});
    const refused = await repositories(credentialId);
    expect(refused.status).toBe(503);
    expect(refused.body).toEqual({error: 'GitHub refused the token: rotate it in Settings › Sources and syncing'});
    const viaPage = await listRepositoryChoicesAction(credentialId, {});
    expect(viaPage).toEqual({ok: false, error: 'GitHub refused the token: rotate it in Settings › Sources and syncing'});

    codeHost = {send: vi.fn(async () => Promise.reject(new TypeError('fetch failed'))) as unknown as typeof fetch, calls: []};
    const down = await repositories(credentialId);
    expect(down.status).toBe(503);
    expect(down.body).toEqual({error: 'GitHub did not answer in time'});

    codeHost = fakeCodeHosts(many(DISCOVERY_MAX_REPOSITORIES + 1), {pageSize: DISCOVERY_MAX_REPOSITORIES});
    const capped = await repositories(credentialId);
    expect(capped.status).toBe(200);
    expect(capped.body).toMatchObject({isCapped: true, total: null});
    expect(capped.body.repositories).toHaveLength(DISCOVERY_MAX_REPOSITORIES);
    expect(repositoryListNote(capped.body)).toBe(`Only the first ${DISCOVERY_MAX_REPOSITORIES} of more than ${DISCOVERY_MAX_REPOSITORIES} repositories are listed: type the name if yours is not among them.`);

    // The name typed links and reads as it always has, whatever the list said.
    codeHost = fakeCodeHosts(HARBOUR, {listStatus: 401});
    const typed = repositoryToLink(SOURCE_PROVIDER.github, null, 'harbour-digital/harbour-bookings');
    const linked = await callApi(tokens.admin, HTTP_METHOD.post, `/api/apps/${await addApp()}/repository`, {body: {provider: SOURCE_PROVIDER.github, ...typed, credentialId}});
    expect(linked.status).toBe(200);
    expect(linked.body.sync).toMatchObject({isOk: true, manifestFile: 'package.json'});
  }, 60_000);

  it('AC4: a repository picked from the list links and reads exactly as the same name typed: Azure DevOps project/repository links its organization, project and repository', async () => {
    const credentialId = await azureToken();
    const appId = await addApp();
    const picked = repositoryChoiceItems((await repositories(credentialId)).body.repositories).find((item) => item.label === 'Portal/harbour-bookings')!;
    const target = repositoryToLink(SOURCE_PROVIDER.azureDevOps, picked.auxiliaryData, '');
    expect(target).toEqual(repositoryToLink(SOURCE_PROVIDER.azureDevOps, null, 'contoso/Portal/harbour-bookings'));

    const linked = await callApi(tokens.admin, HTTP_METHOD.post, `/api/apps/${appId}/repository`, {body: {provider: SOURCE_PROVIDER.azureDevOps, ...target, credentialId}});
    expect(linked.status).toBe(200);
    expect(linked.body.repository).toMatchObject({provider: SOURCE_PROVIDER.azureDevOps, owner: 'contoso', project: 'Portal', name: 'harbour-bookings', credentialId, manifestFile: 'package.json'});
    expect(linked.body.sync).toMatchObject({isOk: true, manifestFile: 'package.json', error: null});
    const dependencies = (await callApi(tokens.admin, HTTP_METHOD.get, `/api/apps/${appId}/dependencies`)).body.dependencies as {name: string}[];
    expect(dependencies.map((dependency) => dependency.name)).toEqual(['react']);
  }, 60_000);

  it('edge: an Azure DevOps name typed as the list shows it (project/repository) is not linked, and the field says to type organization/project/repository, with a list or without', async () => {
    const listed = repositoryNameHints(SOURCE_PROVIDER.azureDevOps, 'Portal/other-repo', true);
    expect(repositoryToLink(SOURCE_PROVIDER.azureDevOps, null, 'Portal/other-repo')).toBeNull();
    expect(listed).toEqual({description: 'Pick one from the list, or type organization/project/repository', emptyText: 'Type organization/project/repository'});
    expect(listed.emptyText).not.toMatch(/as typed/);
    expect(repositoryNameHints(SOURCE_PROVIDER.azureDevOps, '', false)).toEqual({description: 'Type organization/project/repository', emptyText: 'Type organization/project/repository'});
    expect(repositoryNameHints(SOURCE_PROVIDER.azureDevOps, 'contoso/Portal/other-repo', true).emptyText).toBe('No listed repository matches: Link and read uses the name as typed');
    expect(repositoryToLink(SOURCE_PROVIDER.azureDevOps, null, 'contoso/Portal/other-repo')).toEqual({owner: 'contoso', project: 'Portal', name: 'other-repo'});
    expect(repositoryNameHints(SOURCE_PROVIDER.github, 'harbour-digital', false).emptyText).toBe('Type owner/repository');
  });

  it('edge: exactly 100 repositories are all offered with no note; past 100, Azure DevOps says how many there are', async () => {
    codeHost = fakeCodeHosts(many(DISCOVERY_MAX_REPOSITORIES), {pageSize: DISCOVERY_MAX_REPOSITORIES});
    const all = await repositories(await gitHubToken('harbour-digital'));
    expect(all.body).toMatchObject({isCapped: false, total: null});
    expect(all.body.repositories).toHaveLength(DISCOVERY_MAX_REPOSITORIES);
    expect(repositoryListNote(all.body)).toBeNull();

    codeHost = fakeCodeHosts(many(DISCOVERY_MAX_REPOSITORIES + 40));
    const capped = await repositories(await azureToken());
    expect(capped.body).toMatchObject({isCapped: true, total: DISCOVERY_MAX_REPOSITORIES + 40});
    expect(repositoryListNote(capped.body)).toBe(`Only the first ${DISCOVERY_MAX_REPOSITORIES} of ${DISCOVERY_MAX_REPOSITORIES + 40} repositories are listed: type the name if yours is not among them.`);
  }, 60_000);

  it('edge: a token that names no organisation lists the one the Admin names, checked as when a token is added; none, or a name GitHub could not have, is refused before any call', async () => {
    const credentialId = await gitHubToken();
    const unnamed = await repositories(credentialId);
    expect(unnamed.status).toBe(400);
    expect(unnamed.body.error).toMatch(/names no organisation/);
    expect((await repositories(credentialId, `?organization=${encodeURIComponent('../admin')}`)).status).toBe(400);
    expect(codeHost.calls).toEqual([]);

    // Whatever is named, every call stays on the code host's own list path.
    const azure = await azureToken({});
    const steers = ['..%2Fadmin', '%2e%2e', 'evil.example', 'a@evil.example', 'harbour-digital/../../user', 'x'.repeat(5000), 'harbour-digital#', 'harbour-digital?x=1', '//evil.example'];
    for (const steer of steers) {
      await repositories(credentialId, `?organization=${encodeURIComponent(steer)}`);
      await repositories(azure, `?organization=${encodeURIComponent(steer)}&project=Portal`);
      await repositories(azure, `?organization=contoso&project=${encodeURIComponent(steer)}`);
    }
    for (const call of codeHost.calls) {
      const url = new URL(call.url);
      expect([GITHUB_API_URL, AZURE_DEVOPS_URL]).toContain(url.origin);
      expect(url.pathname).toMatch(/^\/(orgs\/[A-Za-z0-9-]+\/repos|[A-Za-z0-9-]+\/[^/]+\/_apis\/git\/repositories)$/);
    }

    const named = await repositories(credentialId, '?organization=harbour-digital');
    expect(named.status).toBe(200);
    expect(named.body.repositories.map((repo: {owner: string; name: string}) => `${repo.owner}/${repo.name}`)).toEqual(['harbour-digital/crew-rota', 'harbour-digital/harbour-bookings', 'harbour-digital/old-website-2019']);
  }, 60_000);

  it('edge: a token revoked after the page was shown is refused before any call to the code host', async () => {
    const credentialId = await gitHubToken('harbour-digital');
    await callApi(tokens.admin, HTTP_METHOD.post, `/api/settings/source-credentials/${credentialId}/revoke`);
    const refused = await repositories(credentialId);
    expect(refused.status).toBe(400);
    expect(refused.body.error).toBe('That token is revoked: choose another');
    expect(codeHost.calls).toEqual([]);
  }, 60_000);

  it("AC5 security: a Member gets 403, and so do a restricted API key and an Admin's AI agent; nothing is read for them", async () => {
    const credentialId = await gitHubToken('harbour-digital');
    expect((await repositories(credentialId, '', tokens.member)).status).toBe(403);
    const {userCode, pollToken} = (await signedOut(HTTP_METHOD.post, '/api/agent-connections', {agentName: 'Register helper'})).body.request;
    expect((await callApi(tokens.admin, HTTP_METHOD.post, `/api/agent-connections/requests/${userCode}/decision`, {body: {decision: 'approve'}})).status).toBe(200);
    const agent = (await signedOut(HTTP_METHOD.post, '/api/agent-connections/token', {pollToken})).body.token as string;
    expect((await repositories(credentialId, '', agent)).status).toBe(403);
    const restricted = (await createApiKey(t.db, workspaceId, 'From Settings', {scopes: [...APPLICATIONS_REGISTER_SCOPES]})).key;
    expect((await repositories(credentialId, '', restricted)).status).toBe(403);
    cookieToken = tokens.member;
    expect(await listRepositoryChoicesAction(credentialId, {})).toEqual({ok: false, error: 'Only an Admin can do that'});
    expect(codeHost.calls).toEqual([]);
  }, 60_000);

  it('AC5 security: a token that names its own organisation lists only that one: another organisation or project in the query is 400, and nothing is read', async () => {
    const gitHub = await repositories(await gitHubToken('harbour-digital'), '?organization=fabrikam-secret');
    const azure = await repositories(await azureToken(), '?organization=fabrikam&project=Payroll');
    for (const refused of [gitHub, azure]) {
      expect(refused.status).toBe(400);
      expect(refused.body.error).toBe('organization: this token names its own organisation and lists only that one, so leave organization and project out');
    }
    expect(codeHost.calls).toEqual([]);
  }, 60_000);

  it("AC5 security: another workspace's token is 404 for its Admin, and nothing is read with it", async () => {
    const credentialId = await gitHubToken('harbour-digital');
    const theirs = await repositories(credentialId, '', tokens.otherAdmin);
    expect(theirs.status).toBe(404);
    expect(theirs.body).toEqual({error: 'Token not found'});
    expect(codeHost.calls).toEqual([]);
  }, 60_000);

  it('AC5 security: the token is used on the server only and never reaches the page, in the answer or in what the action hands the page', async () => {
    const credentialId = await gitHubToken('harbour-digital');
    const answer = await repositories(credentialId);
    const viaPage = await listRepositoryChoicesAction(credentialId, {});
    expect(viaPage.ok).toBe(true);
    expect(codeHost.calls.map((call) => call.headers.authorization)).toEqual([`Bearer ${GITHUB_TOKEN}`, `Bearer ${GITHUB_TOKEN}`]);
    for (const shown of [answer.body, viaPage]) {
      expect(JSON.stringify(shown)).not.toContain(GITHUB_TOKEN);
      expect(JSON.stringify(shown)).not.toContain(GITHUB_TOKEN.slice(-4));
    }

    // Nor when the code host echoes it back: in its error, a redirect, an error page, a broken answer, a slow-down.
    const echoes = [
      () => Response.json({message: `Bad credentials: ${GITHUB_TOKEN}`}, {status: 401}),
      () => new Response(null, {status: 302, headers: {location: `https://evil.example/?t=${GITHUB_TOKEN}`}}),
      () => new Response(`<html>${GITHUB_TOKEN}</html>`, {status: 500}),
      () => new Response(`not json ${GITHUB_TOKEN}`, {status: 200}),
      () => Response.json({message: `slow down ${GITHUB_TOKEN}`}, {status: 429, headers: {'retry-after': '60'}}),
    ];
    for (const echo of echoes) {
      codeHost = {send: vi.fn(async () => echo()) as unknown as typeof fetch, calls: []};
      const echoed = await repositories(credentialId);
      expect(echoed.status).toBe(503);
      expect(JSON.stringify(echoed.body)).not.toContain(GITHUB_TOKEN.slice(-4));
      expect(echoed.body.error).not.toMatch(/no repositories/i);
    }
  }, 60_000);
});
