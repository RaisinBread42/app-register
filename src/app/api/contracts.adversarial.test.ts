import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, CONTRACT_DECISION} from '@/lib/constants';
import {callApi, type RequestOptions} from '@/lib/api/test/client';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApiKey} from '@/lib/services/api-keys';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** ADV-34: the contract endpoints, attacked through the API (responses checked against the OpenAPI document). */
describe('ADV-34 contract API', () => {
  let key: string;
  const api = (method: string, url: string, options?: RequestOptions) => callApi(key, method, url, options);

  beforeEach(async () => {
    t = await createTestDb();
    key = (await createApiKey(t.db, t.workspaceId, 'Adv client')).key;
  });
  afterEach(() => vi.unstubAllGlobals());

  async function newApp(body: Record<string, unknown> = {}) {
    const owner = await api('POST', '/api/people', {body: {name: 'Owner', email: 'owner@example.test'}});
    return (await api('POST', '/api/apps', {body: {name: 'Ledgerline', kind: APP_KIND.saas, ownerId: owner.body.person.id, ...body}})).body.app;
  }

  it('held: a replayed contract POST (same Idempotency-Key, same body) adds no second version; a reused key with another body is refused', async () => {
    const app = await newApp({renewalDate: '2027-03-31'});
    const body = {renewalDate: '2027-03-31', isAutoRenew: false, noticePeriodDays: 30, timeZone: 'UTC', deadlineOverride: null};
    const first = await api('POST', `/api/apps/${app.id}/contract`, {body, idempotencyKey: 'k-1'});
    const again = await api('POST', `/api/apps/${app.id}/contract`, {body, idempotencyKey: 'k-1'});
    expect([first.status, again.status]).toEqual([200, 200]);
    expect(again.body.app.contractHistory).toHaveLength(2);
    const other = await api('POST', `/api/apps/${app.id}/contract`, {body: {...body, noticePeriodDays: 60}, idempotencyKey: 'k-1'});
    expect(other.status).toBeGreaterThanOrEqual(400);
  });

  it('held: archived, unknown and malformed app ids are 404 for both endpoints; NUL in a note is a 400', async () => {
    const app = await newApp({renewalDate: '2027-03-31', noticeDeadline: '2027-01-31'});
    expect((await api('POST', `/api/apps/${app.id}/contract/decision`, {body: {decision: CONTRACT_DECISION.renew, note: 'a\u0000b'}})).status).toBe(400);
    expect((await api('POST', `/api/apps/${app.id}/archive`)).status).toBe(200);
    expect((await api('POST', `/api/apps/${app.id}/contract`, {body: {noticePeriodDays: 30}})).status).toBe(404);
    expect((await api('POST', `/api/apps/${app.id}/contract/decision`, {body: {decision: CONTRACT_DECISION.renew, note: 'x'}})).status).toBe(404);
    expect((await api('POST', `/api/apps/not-a-uuid/contract`, {body: {}})).status).toBe(404);
    expect((await api('POST', `/api/apps/00000000-0000-4000-8000-000000000000/contract/decision`, {body: {decision: CONTRACT_DECISION.renew, note: 'x'}})).status).toBe(404);
  });

  it('ADV-34-1 (API) PATCH {noticeDeadline: null} on an app whose contract has a notice period clears the deadline', async () => {
    const app = await newApp({renewalDate: '2027-03-31'});
    await api('POST', `/api/apps/${app.id}/contract`, {body: {renewalDate: '2027-03-31', noticePeriodDays: 30}});
    const patched = await api('PATCH', `/api/apps/${app.id}`, {body: {noticeDeadline: null}});
    expect(patched.status).toBe(200);
    expect(patched.body.app.noticeDeadline).toBeNull();
  });

  it('ADV-34-6 (API) a time zone in another case, or an alias, is stored under its canonical name (UTC too); an unknown one is a 400', async () => {
    const app = await newApp({renewalDate: '2027-03-31'});
    const lower = await api('POST', `/api/apps/${app.id}/contract`, {body: {renewalDate: '2027-03-31', noticePeriodDays: 30, timeZone: 'europe/london'}});
    const utc = await api('POST', `/api/apps/${app.id}/contract`, {body: {renewalDate: '2027-03-31', noticePeriodDays: 30, timeZone: 'utc'}});
    expect({lower: [lower.status, lower.body.app?.contract?.timeZone], utc: [utc.status, utc.body.app?.contract?.timeZone]}).toEqual({lower: [200, 'Europe/London'], utc: [200, 'UTC']});
    const alias = await api('POST', `/api/apps/${app.id}/contract`, {body: {timeZone: 'US/Pacific'}});
    expect([alias.status, alias.body.app?.contract?.timeZone]).toEqual([200, 'America/Los_Angeles']);
    expect((await api('POST', `/api/apps/${app.id}/contract`, {body: {timeZone: 'Mars/Olympus'}})).status).toBe(400);
  });
});
