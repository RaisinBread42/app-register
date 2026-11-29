import {randomBytes} from 'node:crypto';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, AZURE_DEVOPS_URL, GITHUB_API_URL} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApiKey} from '@/lib/services/api-keys';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** ADV43 Azure DevOps tokens and links through the handlers (PGlite), against the OpenAPI spec (adversarial). Fake code hosts; fictional data only. */

const PAT = 'fictionalazuredevopspat0123456789abcdefghijklmnopq';
const REPO = `${AZURE_DEVOPS_URL}/contoso/Customer%20Portal/_apis/git/repositories/portal-web`;
const LOCK = JSON.stringify({lockfileVersion: 3, packages: {'': {dependencies: {react: '^19.0.0'}}, 'node_modules/react': {version: '19.1.0'}}});

describe('ADV43 Azure DevOps sync through the API (adversarial)', () => {
  let key: string;
  let calls: {url: string; authorization: string}[];
  const api = (method: string, url: string, body?: unknown) => callApi(key, method, url, {body});

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    calls = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        calls.push({url, authorization: (init?.headers as Record<string, string>)?.authorization});
        const [path, query] = url.split('?');
        if (path === REPO) return Response.json({defaultBranch: 'refs/heads/main', isDisabled: false});
        if (path === `${REPO}/pushes`) return Response.json({value: [{date: '2026-11-26T08:00:00Z'}]});
        if (path === `${REPO}/items` && new URLSearchParams(query).get('path') === '/package-lock.json') return new Response(LOCK);
        // Anything else (the registry check after an import included) answers 404.
        return new Response('{}', {status: 404});
      }),
    );
    t = await createTestDb();
    key = (await createApiKey(t.db, t.workspaceId, 'Admin script')).key;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const newApp = async () => {
    const owner = (await api('POST', '/api/people', {name: 'Avery Owner', email: 'avery@example.test'})).body.person;
    return (await api('POST', '/api/apps', {name: 'Customer Portal', kind: APP_KIND.inHouse, ownerId: owner.id})).body.app;
  };

  it('ADV43-20: an Admin adds an Azure DevOps token and links an organization/project/repository; the answer has the project and matches the spec', async () => {
    const app = await newApp();
    const added = await api('POST', '/api/settings/source-credentials', {provider: 'azure_devops', label: 'Code read', token: PAT});
    expect(added.status).toBe(201);
    expect(JSON.stringify(added.body)).not.toContain(PAT);
    const linked = await api('POST', `/api/apps/${app.id}/repository`, {provider: 'azure_devops', owner: 'contoso', project: 'Customer Portal', name: 'portal-web', credentialId: added.body.credential.id});
    expect(linked.status).toBe(200);
    expect(linked.body.sync).toMatchObject({isOk: true, manifestFile: 'package-lock.json'});
    expect(linked.body.repository).toMatchObject({provider: 'azure_devops', owner: 'contoso', project: 'Customer Portal', name: 'portal-web', defaultBranch: 'main'});
    expect(calls.filter((call) => call.url.startsWith(GITHUB_API_URL))).toEqual([]);
    expect(JSON.stringify(linked.body)).not.toContain(PAT);
  }, 60_000);

  it('ADV43-21: a GitHub token is refused for an Azure DevOps link with a 400 and nothing is called; so is an unknown provider', async () => {
    const app = await newApp();
    const github = (await api('POST', '/api/settings/source-credentials', {label: 'GitHub', token: 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop'})).body.credential;
    const refused = await api('POST', `/api/apps/${app.id}/repository`, {provider: 'azure_devops', owner: 'contoso', project: 'Customer Portal', name: 'portal-web', credentialId: github.id});
    expect(refused.status).toBe(400);
    expect((await api('POST', '/api/settings/source-credentials', {provider: 'gitlab', label: 'GitLab', token: PAT})).status).toBe(400);
    expect(calls).toEqual([]);
    expect((await api('GET', `/api/apps/${app.id}/repository`)).body.repository).toBeNull();
  }, 60_000);
});
