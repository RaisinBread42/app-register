import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_CRITICALITY, APP_ENVIRONMENT, APP_KIND, APPLICATIONS_REGISTER_SCOPES, AUDIT_ACTION, SCORING_VERSION} from '@/lib/constants';
import {callApi, type RequestOptions} from '@/lib/api/test/client';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApiKey} from '@/lib/services/api-keys';
import {fakeRegistry} from '@/lib/services/test/fake-registry';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** [32] The scoring setting and its dry run, through the API (shapes checked against the OpenAPI document). */
describe('scoring setting API', () => {
  let key: string;
  const api = (method: string, url: string, options?: RequestOptions) => callApi(key, method, url, options);

  beforeEach(async () => {
    t = await createTestDb();
    key = (await createApiKey(t.db, t.workspaceId, 'Test client')).key;
  });
  afterEach(() => vi.unstubAllGlobals());

  async function appWithDependency(name: string, criticality: string, version: string) {
    const owner = await api('POST', '/api/people', {body: {name: `${name} owner`, email: `${name.toLowerCase()}@example.test`}});
    const app = await api('POST', '/api/apps', {
      body: {name, kind: APP_KIND.inHouse, ownerId: owner.body.person.id, criticality, environments: [APP_ENVIRONMENT.production]},
    });
    await api('POST', `/api/apps/${app.body.app.id}/dependencies`, {body: {name: 'express', currentVersion: version}});
    return app.body.app.id as string;
  }

  it('v1 is the default; the dry run scores every active app both ways and changes nothing; switching to v2 needs an approval note, is audited once, and rescores every app; an unknown version is a 400', async () => {
    vi.stubGlobal('fetch', fakeRegistry({latest: {express: '5.0.0'}}).fetch);
    const critical = await appWithDependency('Ledger', APP_CRITICALITY.critical, '3.0.0');
    const low = await appWithDependency('Intranet', APP_CRITICALITY.low, '5.0.0');

    const before = await api('GET', '/api/settings/scoring');
    expect(before.status).toBe(200);
    expect(before.body.version).toBe(SCORING_VERSION.v1);
    expect(before.body.comparison).toEqual([
      {appId: low, name: 'Intranet', v1: {score: 100, status: 'ok'}, v2: {score: 100, status: 'ok', coverage: {checked: 1, total: 1}}},
      // A major version behind: 3 points in v1; 3 × 1.5 = 4.5, rounded to 5, for a critical app in v2.
      {appId: critical, name: 'Ledger', v1: {score: 97, status: 'ok'}, v2: {score: 95, status: 'ok', coverage: {checked: 1, total: 1}}},
    ]);
    expect((await api('GET', `/api/apps/${critical}`)).body.app.health).toMatchObject({score: 97, scoringVersion: SCORING_VERSION.v1});

    // v2 needs a stakeholder's approval: the switch says who approved it, and is an audit event.
    const unapproved = await api('PATCH', '/api/settings/scoring', {body: {version: SCORING_VERSION.v2}});
    expect(unapproved.status).toBe(400);
    expect(unapproved.body.error).toMatch(/who approved scoring v2/);
    const note = 'Approved by the IT director on 2 Dec 2026';
    const switched = await api('PATCH', '/api/settings/scoring', {body: {version: SCORING_VERSION.v2, note}});
    expect(switched.status).toBe(200);
    await api('PATCH', '/api/settings/scoring', {body: {version: SCORING_VERSION.v2, note}});
    const events = (await api('GET', '/api/audit-events')).body.events.filter((event: {action: string}) => event.action === AUDIT_ACTION.scoringChanged);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({fromValue: SCORING_VERSION.v1, toValue: SCORING_VERSION.v2, note, subjectKind: 'workspace'});
    expect(switched.body.version).toBe(SCORING_VERSION.v2);
    expect((await api('GET', `/api/apps/${critical}`)).body.app.health).toMatchObject({score: 95, scoringVersion: SCORING_VERSION.v2});
    expect((await api('GET', '/api/apps')).body.apps.map((app: {health: {scoringVersion: string}}) => app.health.scoringVersion)).toEqual([SCORING_VERSION.v2, SCORING_VERSION.v2]);

    const refused = await api('PATCH', '/api/settings/scoring', {body: {version: 'v3'}});
    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatch(/version: choose v1 or v2/);
    expect((await api('GET', '/api/settings/scoring')).body.version).toBe(SCORING_VERSION.v2);
  });

  it('a key scoped to the applications register cannot read or change the scoring setting', async () => {
    const scoped = (await createApiKey(t.db, t.workspaceId, 'Agent', {scopes: APPLICATIONS_REGISTER_SCOPES})).key;
    expect((await callApi(scoped, 'GET', '/api/settings/scoring')).status).toBe(403);
    expect((await callApi(scoped, 'PATCH', '/api/settings/scoring', {body: {version: SCORING_VERSION.v2}})).status).toBe(403);
    expect((await api('GET', '/api/settings/scoring')).body.version).toBe(SCORING_VERSION.v1);
  });
});
