import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {API_HEADER, OSV_API_URL, STACK_CHECK_DAILY_LIMIT_PER_ADDRESS, STACK_CHECK_DAILY_LIMIT_TOTAL} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {stackCheckPackages, stackChecks} from '@/lib/db/schema';
import {runPublicStackCheck} from '@/lib/services/stack-checks';
import {fakePublicSources, type FakePublicSources} from '@/lib/services/test/fake-public-sources';
import {findingsSummary, quietLine} from '@/lib/ui/stack-check';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** [91] Adversarial review of the free public stack check (PR #187). Fictional data only; fake public sources, no network. */

const SOURCES: FakePublicSources = {
  latest: {xlsx: '0.20.2', express: '4.21.2', twilio: '5.3.0'},
  advisories: {
    'xlsx@0.18.5': [{id: 'GHSA-4r6h-8v6p-xvw6', severity: 'CRITICAL', summary: 'Prototype pollution in sheet parsing'}],
    'twilio@5.3.0': [{id: 'GHSA-low0-0000-0000', severity: 'LOW', summary: 'A minor issue'}],
  },
  endOfLife: {},
};

let urls: string[];

function useSources(sources: FakePublicSources = SOURCES) {
  const fake = fakePublicSources(sources);
  urls = fake.urls;
  vi.stubGlobal('fetch', fake.fetch);
}

const check = (body: string, address = '198.51.100.23') => callApi('', 'POST', '/api/stack-checks', {key: null, body, headers: {[API_HEADER.forwardedFor]: address}});

describe('[91] free public stack check: adversarial', () => {
  beforeEach(async () => {
    t = await createTestDb();
    useSources();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('ADV91-1: the npm registry failing for a package does not hide its critical advisory behind "No known advisories"', async () => {
    useSources({...SOURCES, down: ['xlsx', 'express']});
    const answer = await check(JSON.stringify({name: 'harbour-bookings', dependencies: {xlsx: '0.18.5', express: '4.21.2'}}));
    // Contract (stack-check.ts checkStack, PR edge case): a result never claims "no known issues" it did not check.
    const said = answer.status === 201 ? `${findingsSummary(answer.body.check)} · ${quietLine(answer.body.check)}` : 'refused';
    expect(said).not.toMatch(/No known advisories/);
  });

  it('ADV91-2: a package whose version is a range (not exact) is never sent to OSV, so it is not shown as "no known issues"', async () => {
    const answer = await check(JSON.stringify({name: 'harbour-bookings', dependencies: {xlsx: '0.18.x'}}));
    expect(answer.status).toBe(201);
    const askedOsv = urls.some((url) => url.startsWith(OSV_API_URL));
    expect(askedOsv || !quietLine(answer.body.check).includes('no known issues'), quietLine(answer.body.check)).toBe(true);
  });

  it('ADV91-3: a package OSV reports an advisory for (low) is not described as having "no known issues"', async () => {
    const answer = await check(JSON.stringify({name: 'harbour-bookings', dependencies: {twilio: '5.3.0'}}));
    expect(answer.status).toBe(201);
    expect(quietLine(answer.body.check)).not.toMatch(/twilio 5\.3\.0.*no known issues/);
  });

  it('ADV91-4: a stored result holds no personal data or secrets from dependency specs (AC3), and the share link does not serve them', async () => {
    const file = JSON.stringify({
      name: 'harbour-bookings',
      dependencies: {
        'harbour-ui': 'file:/Users/priya.example/work/harbour-ui',
        'harbour-lib': 'git+https://priya.example:ghp_FAKEFAKEFAKEFAKE@github.com/harbour-digital/harbour-lib.git',
      },
    });
    const answer = await check(file);
    expect(answer.status).toBe(201);
    const stored = JSON.stringify([await t.db.select().from(stackChecks), await t.db.select().from(stackCheckPackages)]);
    expect(stored).not.toMatch(/priya|ghp_/i);
    const shared = await callApi('', 'GET', `/api/stack-checks/${answer.body.token}`, {key: null});
    expect(JSON.stringify(shared.body)).not.toMatch(/priya|ghp_/i);
  });

  it(`ADV91-5: one attacker in one IPv6 /64 spends the day's ${STACK_CHECK_DAILY_LIMIT_TOTAL} checks with invalid input, locking every other visitor out`, async () => {
    const addresses = STACK_CHECK_DAILY_LIMIT_TOTAL / STACK_CHECK_DAILY_LIMIT_PER_ADDRESS;
    for (let host = 1; host <= addresses; host++) {
      for (let i = 0; i < STACK_CHECK_DAILY_LIMIT_PER_ADDRESS; i++) {
        // Not a package.json and not a URL: no outside source is called, yet each one counts.
        await expect(runPublicStackCheck(t.db, 'x', `2001:db8:1:1::${host.toString(16)}`)).rejects.toThrow();
      }
    }
    expect(urls).toEqual([]);
    const legitimate = await check(JSON.stringify({name: 'harbour-bookings', dependencies: {express: '4.21.2'}}), '203.0.113.50');
    expect(legitimate.status).not.toBe(429);
  }, 120_000);
});
