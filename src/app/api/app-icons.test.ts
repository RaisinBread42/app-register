import {beforeEach, describe, expect, it, vi} from 'vitest';
import {API_HEADER, ICON_CACHE_CONTROL, ICON_FAILURE, ICON_TYPE, NOSNIFF, SVG_ICON_CSP} from '@/lib/constants';
import {callApi, type RequestOptions} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApiKey} from '@/lib/services/api-keys';
import {fakeWebsites, html, png, PNG_BYTES} from '@/lib/services/test/fake-websites';

let t: TestDb;
/** The websites the API's icon fetches reach: no real network in unit tests. */
let sites = fakeWebsites({pages: {}});

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));
vi.mock('@/lib/services/icon-network', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/services/icon-network')>()),
  nodeIconNetwork: {resolve: (host: string, signal: AbortSignal) => sites.network.resolve(host, signal), get: (url: URL, address: string, signal: AbortSignal) => sites.network.get(url, address, signal)},
}));

const SITE = 'https://atlas.example';
const DNS = {'atlas.example': ['93.184.216.34']};
const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><circle r="4"/></svg>';

describe('API: application icons [80]', () => {
  let key: string;
  let ownerId: string;
  const api = (method: string, url: string, options?: RequestOptions) => callApi(key, method, url, options);

  beforeEach(async () => {
    t = await createTestDb();
    key = (await createApiKey(t.db, t.workspaceId, 'Test client')).key;
    ownerId = (await api('POST', '/api/people', {body: {name: 'Ada Owner', email: 'ada@example.test'}})).body.person.id;
    sites = fakeWebsites({dns: DNS, pages: {[`${SITE}/`]: html('<link rel="icon" href="/i.png">'), [`${SITE}/i.png`]: png()}});
  });

  const addApp = (websiteUrl?: string) => api('POST', '/api/apps', {body: {name: 'Atlas', kind: 'saas', ownerId, websiteUrl}});

  it('AC2: an app saved with a website has its icon stored and served from the register', async () => {
    const created = await addApp(SITE);
    expect(created.status).toBe(201);
    expect(created.body.app.websiteUrl).toBe(SITE);
    const app = (await api('GET', `/api/apps/${created.body.app.id}`)).body.app;
    expect(app).toMatchObject({hasIcon: true, iconFailure: null});
    expect((await api('GET', '/api/apps')).body.apps[0]).toMatchObject({hasIcon: true, iconFetchedAt: app.iconFetchedAt});

    const icon = await api('GET', `/api/apps/${app.id}/icon`);
    expect(icon.status).toBe(200);
    expect(icon.body).toEqual(Buffer.from(PNG_BYTES));
    expect(Object.fromEntries(icon.headers)).toMatchObject({[API_HEADER.contentType]: ICON_TYPE.png, [API_HEADER.cacheControl]: ICON_CACHE_CONTROL, [API_HEADER.contentTypeOptions]: NOSNIFF});
  });

  it('AC4: "Fetch again" fetches now and "Use initials instead" clears the icon', async () => {
    const {id} = (await addApp(SITE)).body.app;
    const initials = await api('POST', `/api/apps/${id}/icon/initials`);
    expect(initials.body.app).toMatchObject({hasIcon: false, iconFailure: null});
    expect((await api('GET', `/api/apps/${id}/icon`)).status).toBe(404);
    const again = await api('POST', `/api/apps/${id}/icon/refresh`);
    expect(again.body.app).toMatchObject({hasIcon: true, iconFailure: null});
  });

  it('AC6: a site that is down never blocks the save: the app is saved, keeps its initials and says why', async () => {
    sites = fakeWebsites({dns: DNS, pages: {}, down: ['atlas.example']});
    const created = await addApp(SITE);
    expect(created.status).toBe(201);
    const app = (await api('GET', `/api/apps/${created.body.app.id}`)).body.app;
    expect(app).toMatchObject({name: 'Atlas', websiteUrl: SITE, hasIcon: false, iconFailure: ICON_FAILURE.unreachable});
    expect((await api('POST', `/api/apps/${app.id}/icon/refresh`)).body.app.iconFailure).toBe(ICON_FAILURE.unreachable);
  });

  it('AC5: an SVG icon is served so no script in it can run', async () => {
    sites = fakeWebsites({dns: DNS, pages: {[`${SITE}/`]: html('<link rel="icon" href="/i.svg">'), [`${SITE}/i.svg`]: {headers: {[API_HEADER.contentType]: ICON_TYPE.svg}, body: SVG}}});
    const {id} = (await addApp(SITE)).body.app;
    const icon = await api('GET', `/api/apps/${id}/icon`);
    expect(icon.headers.get(API_HEADER.contentType)).toBe(ICON_TYPE.svg);
    expect(icon.headers.get(API_HEADER.contentSecurityPolicy)).toBe(SVG_ICON_CSP);
    expect(icon.headers.get(API_HEADER.contentTypeOptions)).toBe(NOSNIFF);
  });

  it('AC5: the icon route needs a key or session and stays in its workspace', async () => {
    const {id} = (await addApp(SITE)).body.app;
    expect((await api('GET', `/api/apps/${id}/icon`, {key: null})).status).toBe(401);
    const other = newId();
    await t.db.insert(workspaces).values({id: other, name: 'Fabrikam', slug: 'fabrikam'});
    const otherKey = (await createApiKey(t.db, other, 'Fabrikam client')).key;
    for (const [method, path] of [['GET', ''], ['POST', '/refresh'], ['POST', '/initials']]) {
      expect((await callApi(otherKey, method, `/api/apps/${id}/icon${path}`)).status, `${method} ${path}`).toBe(404);
    }
    expect((await api('GET', `/api/apps/${id}`)).body.app.hasIcon).toBe(true);
  });

  it('a website that is not http or https is refused with a 400; an app with no website has no icon to serve', async () => {
    expect((await addApp('javascript:alert(1)')).status).toBe(400);
    const {id} = (await addApp()).body.app;
    expect((await api('GET', `/api/apps/${id}/icon`)).status).toBe(404);
    expect((await api('POST', `/api/apps/${id}/icon/refresh`)).status).toBe(400);
    expect(sites.reached).toEqual([]);
  });
});
