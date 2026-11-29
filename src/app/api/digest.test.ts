import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, NOTICE_CATEGORY, NOTICE_SEVERITY} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApiKey} from '@/lib/services/api-keys';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** [40] The weekly digest routes through the handlers (PGlite), each answer checked against the OpenAPI spec. Fictional data only. */

describe('[40] weekly digest API', () => {
  let key: string;
  const api = (method: string, url: string, body?: unknown) => callApi(key, method, url, {body});

  beforeEach(async () => {
    t = await createTestDb();
    key = (await createApiKey(t.db, t.workspaceId, 'Daily job')).key;
    vi.stubEnv('EMAIL_FROM', 'register@example.test');
    // The notice is entered on Wednesday 25 Nov; the daily job runs on Monday 30 Nov, when that week is complete.
    vi.useFakeTimers({toFake: ['Date']});
    vi.setSystemTime(new Date('2026-11-25T10:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('AC3/AC4: an Admin opts people in, runs the dry run, turns the digest on; the daily job sends it once per person and week', async () => {
    const avery = (await api('POST', '/api/people', {name: 'Avery Owner', email: 'avery@example.test'})).body.person;
    const app = (await api('POST', '/api/apps', {name: 'Northwind Portal', kind: APP_KIND.saas, ownerId: avery.id, noticeDeadline: '2099-01-01'})).body.app;
    await api('POST', '/api/notices', {category: NOTICE_CATEGORY.pricing, severity: NOTICE_SEVERITY.high, title: 'Per-seat price rises 8%', summary: 'The supplier wrote to us.', effectiveOn: '2027-01-01', sourceUrl: 'https://supplier.example/notice', appIds: [app.id]});

    vi.setSystemTime(new Date('2026-11-30T08:00:00Z'));
    const off = await api('POST', '/api/digests/send');
    expect(off.body.digest).toEqual({isSendingEnabled: false, week: null, sent: 0, skipped: 0, failed: 0, interrupted: 0});
    const set = await api('PATCH', '/api/settings/digest', {recipientIds: [avery.id], timeZone: 'Europe/London'});
    expect(set.body.settings).toEqual({isSendingEnabled: false, isSentWhenEmpty: false, timeZone: 'Europe/London', recipientIds: [avery.id]});
    expect((await api('POST', '/api/digests/dry-run')).body.digest.plan).toHaveLength(1);
    await api('PATCH', '/api/settings/digest', {isSendingEnabled: true});
    const first = await api('POST', '/api/digests/send');
    const again = await api('POST', '/api/digests/send');
    expect(first.body.digest).toMatchObject({week: {start: '2026-11-23', end: '2026-11-29'}, sent: 1, skipped: 0});
    expect(again.body.digest).toMatchObject({sent: 0, skipped: 0});
    expect((await api('GET', '/api/settings/digest')).body.deliveries).toHaveLength(1);
    expect((await api('PATCH', '/api/settings/digest', {timeZone: 'Not/AZone'})).status).toBe(400);
  }, 60_000);
});
