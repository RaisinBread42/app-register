import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {API_KEY_SCOPE, APP_KIND} from '@/lib/constants';
import {callApi, type RequestOptions} from '@/lib/api/test/client';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApiKey} from '@/lib/services/api-keys';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** [36] Adversarial review: the entered-notice routes end to end through the handlers (PGlite). */
describe('[36] adversarial: entered notices API', () => {
  let key: string;
  const api = (method: string, url: string, options?: RequestOptions) => callApi(key, method, url, options);

  beforeEach(async () => {
    t = await createTestDb();
    key = (await createApiKey(t.db, t.workspaceId, 'Test client')).key;
  });
  afterEach(() => vi.unstubAllGlobals());

  async function newApp(name: string): Promise<string> {
    const owner = await api('POST', '/api/people', {body: {name: 'Owner', email: `${name.toLowerCase().replace(/\W/g, '')}@example.test`}});
    return (await api('POST', '/api/apps', {body: {name, kind: APP_KIND.saas, ownerId: owner.body.person.id}})).body.app.id;
  }
  const body = (appIds: string[]) => ({category: 'pricing', severity: 'high', title: 'Per-seat price rises 8%', summary: 'From £10 to £10.80.', effectiveOn: '2027-01-01', appIds});

  it('HELD a key scoped to the applications register gets 403 on both new routes; a replay with another body is a 422', async () => {
    const appId = await newApp('Ledgerline');
    const scoped = (await createApiKey(t.db, t.workspaceId, 'Scoped', {scopes: [API_KEY_SCOPE.appsWrite]})).key;
    expect((await callApi(scoped, 'POST', '/api/notices', {body: body([appId])})).status).toBe(403);
    const created = await api('POST', '/api/notices', {body: body([appId]), idempotencyKey: 'same-key'});
    expect(created.status).toBe(201);
    expect((await callApi(scoped, 'POST', `/api/notices/${created.body.notice.id}/links`, {body: {appIds: [appId]}})).status).toBe(403);
    expect((await api('POST', '/api/notices', {body: {...body([appId]), title: 'Another'}, idempotencyKey: 'same-key'})).status).toBe(422);
  });

  it('HELD enter → handle → undo through the routes: each step is in the score history with its cause, and the audit note names the notice', async () => {
    const appId = await newApp('Ledgerline');
    const notice = (await api('POST', '/api/notices', {body: body([appId])})).body.notice;
    const matchId = notice.matches[0].id;
    expect((await api('POST', `/api/notice-matches/${matchId}/status`, {body: {status: 'handled', note: 'Budget raised'}})).status).toBe(200);
    expect((await api('POST', `/api/notice-matches/${matchId}/undo`, {body: {}})).status).toBe(200);

    const history = (await api('GET', `/api/apps/${appId}/score-history`)).body.snapshots.map((s: {cause: string; deductions: unknown[]}) => [s.cause, s.deductions.length]);
    expect(history.slice(-3)).toEqual([
      ['notice_entered', 1],
      ['notice_action', 0],
      ['notice_action', 1],
    ]);
    const notes = (await api('GET', `/api/audit-events?appId=${appId}`)).body.events.filter((e: {action: string}) => e.action === 'app.score_changed').map((e: {note: string}) => e.note);
    expect(notes).toEqual(expect.arrayContaining([expect.stringContaining('Notice entered: new: Per-seat price rises 8% (−12)')]));
  });
});
