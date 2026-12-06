import {randomBytes} from 'node:crypto';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, APPLICATIONS_REGISTER_SCOPES, DISCOVERY_MAX_REPOSITORIES, ENV, HTTP_METHOD, MEMBER_ROLE, SOURCE_PROVIDER} from '@/lib/constants';
import {callApi as callApiOnce, fetchFromRoutes, type RequestOptions} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {auditEvents, discoveredRepositories, proposals, sourceCredentials, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {signIn} from '@/lib/services/sessions';
import {fakeCodeHosts, type FakeRepository} from '@/lib/services/test/fake-code-hosts';
import {addUser, createFirstAdmin} from '@/lib/services/users';
import {repositoryChoiceItems, repositoryListNote, repositoryToLink} from '@/lib/ui/app-detail';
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
  const azureToken = () => addToken({provider: SOURCE_PROVIDER.azureDevOps, label: 'Contoso code read', token: AZURE_TOKEN, organization: 'contoso', project: 'Portal'});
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
    expect(refused.body).toEqual({error: 'GitHub refused the token: rotate it in Settings › Monitoring sources'});
    const viaPage = await listRepositoryChoicesAction(credentialId, {});
    expect(viaPage).toEqual({ok: false, error: 'GitHub refused the token: rotate it in Settings › Monitoring sources'});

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

  it('AC5 security: a Member gets 403, and so does a restricted API key; nothing is read for them', async () => {
    const credentialId = await gitHubToken('harbour-digital');
    expect((await repositories(credentialId, '', tokens.member)).status).toBe(403);
    const restricted = (await createApiKey(t.db, workspaceId, 'From Settings', {scopes: [...APPLICATIONS_REGISTER_SCOPES]})).key;
    expect((await repositories(credentialId, '', restricted)).status).toBe(403);
    cookieToken = tokens.member;
    expect(await listRepositoryChoicesAction(credentialId, {})).toEqual({ok: false, error: 'Only an Admin can do that'});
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
  }, 60_000);
});
