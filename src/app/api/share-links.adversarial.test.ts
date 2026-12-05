import {beforeEach, describe, expect, it, vi} from 'vitest';
import {API_HEADER, SHARE_VIEW_RATE_LIMIT} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {createTestDb, type TestDb} from '@/lib/db/test-db';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/**
 * [90] Adversarial review: the public share route's rate limit (PGlite). The UAT ingress (Azure Container Apps) appends
 * the real client address to X-Forwarded-For, so the first hop is whatever the client sent.
 */
describe('[90] adversarial: public share route rate limit', () => {
  const guessed = 'Z'.repeat(43);
  const visit = (forwardedFor: string) => callApi('', 'GET', `/api/shared/${guessed}`, {key: null, headers: {[API_HEADER.forwardedFor]: forwardedFor}});

  beforeEach(async () => {
    t = await createTestDb();
  });

  it('ADV05 AC3: one client guessing tokens is limited even when it makes up a new X-Forwarded-For on every request', async () => {
    const client = '192.0.2.50';
    const statuses: number[] = [];
    for (let count = 0; count <= SHARE_VIEW_RATE_LIMIT; count += 1) {
      statuses.push((await visit(`10.9.${Math.floor(count / 250)}.${count % 250}, ${client}`)).status);
    }
    expect(statuses).toContain(429);
  });

  it('ADV06 AC3: another client cannot use up a real visitor’s allowance by sending the visitor’s address as its first hop', async () => {
    const victim = '198.51.100.23';
    for (let count = 0; count < SHARE_VIEW_RATE_LIMIT; count += 1) {
      await visit(`${victim}, 192.0.2.66`);
    }
    expect((await visit(victim)).status).toBe(404);
  });
});
