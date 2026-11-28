import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {API_KEY_SCOPE, APP_KIND, AUDIT_ACTION, CONTRACT_DECISION} from '@/lib/constants';
import {callApi, type RequestOptions} from '@/lib/api/test/client';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApiKey} from '@/lib/services/api-keys';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** [34] The contract and decision endpoints (shapes checked against the OpenAPI document). */
describe('contract API', () => {
  let key: string;
  const api = (method: string, url: string, options?: RequestOptions) => callApi(key, method, url, options);

  beforeEach(async () => {
    t = await createTestDb();
    key = (await createApiKey(t.db, t.workspaceId, 'Test client')).key;
  });
  afterEach(() => vi.unstubAllGlobals());

  async function newApp(body: Record<string, unknown> = {}) {
    const owner = await api('POST', '/api/people', {body: {name: 'Owner', email: 'owner@example.test'}});
    return (await api('POST', '/api/apps', {body: {name: 'Ledgerline', kind: APP_KIND.saas, ownerId: owner.body.person.id, ...body}})).body.app;
  }

  it('dates typed with the app start its contract; a saved contract answers with the app, its contract, history and decisions', async () => {
    const app = await newApp({renewalDate: '2027-03-31', noticeDeadline: '2027-01-31'});
    // Both dates: the gap is the notice period, as the migration copies them.
    expect(app.contract).toMatchObject({renewalDate: '2027-03-31', noticePeriodDays: 59, cancellationDeadline: '2027-01-31', isDeadlineManual: false});
    expect(app.contractHistory).toHaveLength(1);

    const saved = await api('POST', `/api/apps/${app.id}/contract`, {body: {renewalDate: '2027-03-31', isAutoRenew: true, noticePeriodDays: 90, timeZone: 'Europe/London', deadlineOverride: null}});
    expect(saved.status).toBe(200);
    expect(saved.body.app.contract).toMatchObject({cancellationDeadline: '2026-12-31', isDeadlineManual: false, isAutoRenew: true, timeZone: 'Europe/London', isOverdue: false, decision: null});
    expect(saved.body.app.noticeDeadline).toBe('2026-12-31');
    expect(saved.body.app.contractHistory).toHaveLength(2);

    expect((await api('POST', `/api/apps/${app.id}/contract`, {body: {timeZone: 'Nowhere/Land'}})).status).toBe(400);
    expect((await api('POST', `/api/apps/${app.id}/contract`, {body: {noticePeriodDays: 'ninety'}})).status).toBe(400);
  });

  it('a decision is recorded against the current deadline, is in the history and the audit trail, and a bad one is a 400', async () => {
    const app = await newApp({renewalDate: '2027-03-31', noticeDeadline: '2027-01-31'});
    expect((await api('POST', `/api/apps/${app.id}/contract/decision`, {body: {decision: 'later', note: 'x'}})).status).toBe(400);
    expect((await api('POST', `/api/apps/${app.id}/contract/decision`, {body: {decision: CONTRACT_DECISION.renew}})).status).toBe(400);

    const decided = await api('POST', `/api/apps/${app.id}/contract/decision`, {body: {decision: CONTRACT_DECISION.renew, note: 'Budget approved'}});
    expect(decided.status).toBe(200);
    expect(decided.body.app.contract.decision).toMatchObject({decision: CONTRACT_DECISION.renew, deadline: '2027-01-31', note: 'Budget approved'});
    expect(decided.body.app.contractDecisions).toHaveLength(1);
    const events = (await api('GET', `/api/audit-events?appId=${app.id}`)).body.events;
    // [50] The deadline notice the decision closes has its own event after it.
    expect(events.find((event: {action: string}) => event.action === AUDIT_ACTION.contractDecided)).toMatchObject({toValue: CONTRACT_DECISION.renew, appName: 'Ledgerline'});
  });

  it('a key without the applications write scope cannot change a contract or record a decision', async () => {
    const app = await newApp({renewalDate: '2027-03-31'});
    const scoped = (await createApiKey(t.db, t.workspaceId, 'Pipeline', {scopes: [API_KEY_SCOPE.dependenciesRead, API_KEY_SCOPE.dependenciesWrite]})).key;
    expect((await callApi(scoped, 'POST', `/api/apps/${app.id}/contract`, {body: {noticePeriodDays: 30}})).status).toBe(403);
    expect((await callApi(scoped, 'POST', `/api/apps/${app.id}/contract/decision`, {body: {decision: CONTRACT_DECISION.cancel, note: 'x'}})).status).toBe(403);
  });
});
