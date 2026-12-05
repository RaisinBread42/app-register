import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  API_HEADER,
  GITHUB_API_URL,
  NPM_REGISTRY_URL,
  OSV_API_URL,
  STACK_CHECK_ALL_VISITORS,
  STACK_CHECK_DAILY_LIMIT_PER_ADDRESS,
  STACK_CHECK_DAILY_LIMIT_TOTAL,
  STACK_CHECK_GITHUB_HOUR_PREFIX,
  STACK_CHECK_GITHUB_HOURLY_LIMIT,
  STACK_CHECK_FINDING,
  STACK_CHECK_INPUT_MAX_BYTES,
  STACK_CHECK_MAX_PACKAGES,
  STACK_CHECK_RESULT_DAYS,
} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {stackCheckFindings, stackCheckPackages, stackCheckRateLimits, stackChecks, stackCheckSalts} from '@/lib/db/schema';
import {END_OF_LIFE_API} from '@/lib/hosting-catalog';
import {createApiKey} from '@/lib/services/api-keys';
import {getStackCheck, runPublicStackCheck} from '@/lib/services/stack-checks';
import {signIn} from '@/lib/services/sessions';
import {createFirstAdmin} from '@/lib/services/users';
import {fakePublicSources, type FakePublicSources} from '@/lib/services/test/fake-public-sources';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** [91] The free public stack check, through the route handlers (PGlite) with fake public sources. Fictional data only. */

const PACKAGE_JSON = JSON.stringify({
  name: 'harbour-bookings',
  author: 'Priya Example <priya@example.test>',
  engines: {node: '16.x'},
  dependencies: {'@angular/core': '14.2.12', express: '^4.21.2', xlsx: '0.18.5', twilio: '5.3.0', lodash: '3.10.1', 'harbour-internal-ui': '2.0.0'},
  devDependencies: {vitest: '1.0.0'},
});

const SOURCES: FakePublicSources = {
  latest: {'@angular/core': '21.0.1', express: '4.21.2', xlsx: '0.20.2', twilio: '5.3.0', lodash: '4.17.21', vitest: '3.2.4'},
  advisories: {
    'xlsx@0.18.5': [{id: 'GHSA-4r6h-8v6p-xvw6', severity: 'CRITICAL', summary: 'Prototype pollution in sheet parsing'}],
    'twilio@5.3.0': [{id: 'GHSA-low0-0000-0000', severity: 'LOW', summary: 'A minor issue'}],
  },
  endOfLife: {
    nodejs: [
      {name: '22', eolFrom: '2027-04-30'},
      {name: '16', eolFrom: '2023-09-11'},
    ],
    angular: [
      {name: '21', eolFrom: '2027-05-19'},
      {name: '14', eolFrom: '2023-11-18'},
    ],
  },
  repositories: {'harbour-digital/harbour-bookings': PACKAGE_JSON},
};

const VISITOR = {[API_HEADER.forwardedFor]: '198.51.100.23'};
const PUBLIC_HOSTS = [NPM_REGISTRY_URL, OSV_API_URL, END_OF_LIFE_API, GITHUB_API_URL];

let urls: string[];

function useSources(sources: FakePublicSources = SOURCES) {
  const fake = fakePublicSources(sources);
  urls = fake.urls;
  vi.stubGlobal('fetch', fake.fetch);
}

const check = (body: string, headers: Record<string, string> = VISITOR) => callApi('', 'POST', '/api/stack-checks', {key: null, body, headers});

describe('[91] free public stack check', () => {
  beforeEach(async () => {
    t = await createTestDb();
    useSources();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('AC1: anyone, signed out, checks a pasted package.json or a public GitHub repository, which is read only through the GitHub API', async () => {
    const pasted = await check(PACKAGE_JSON);
    expect(pasted.status).toBe(201);
    expect(pasted.body.check.projectName).toBe('harbour-bookings');

    const fromRepository = await check('https://github.com/harbour-digital/harbour-bookings');
    expect(fromRepository.status).toBe(201);
    expect(fromRepository.body.check.findings).toEqual(pasted.body.check.findings);
    expect(urls).toContain(`${GITHUB_API_URL}/repos/harbour-digital/harbour-bookings/contents/package.json`);
    expect(urls.every((url) => PUBLIC_HOSTS.some((host) => url.startsWith(`${host}/`))), urls.join('\n')).toBe(true);
  });

  it('AC2: it shows the things to fix (critical advisories, past end of support, a major version behind), each with its source link', async () => {
    const {findings, packages} = (await check(PACKAGE_JSON)).body.check;
    expect(findings.map((finding: {kind: string; subject: string; sourceUrl: string}) => [finding.kind, finding.subject, finding.sourceUrl])).toEqual([
      [STACK_CHECK_FINDING.advisory, 'xlsx', 'https://osv.dev/vulnerability/GHSA-4r6h-8v6p-xvw6'],
      [STACK_CHECK_FINDING.endOfSupport, 'engines.node', 'https://endoflife.date/nodejs'],
      [STACK_CHECK_FINDING.endOfSupport, '@angular/core', 'https://endoflife.date/angular'],
      [STACK_CHECK_FINDING.outdated, 'lodash', 'https://www.npmjs.com/package/lodash'],
    ]);
    expect(findings[0]).toMatchObject({severity: 'critical', advisoryId: 'GHSA-4r6h-8v6p-xvw6', latestVersion: '0.20.2'});
    expect(findings[1]).toMatchObject({label: 'Node.js', version: '16.x', endOfSupportOn: '2023-09-11'});
    // A low advisory, a dev dependency behind, and Angular's own major lag (already past end of support) are not extra things to fix.
    expect(packages.find((pkg: {name: string}) => pkg.name === 'harbour-internal-ui')).toMatchObject({isOnNpm: false});
  });

  it('AC3: the result has a shareable link: a random token stored only as a hash, gone after 30 days, holding no personal data', async () => {
    const {token} = (await check(PACKAGE_JSON)).body;
    expect((await callApi('', 'GET', `/api/stack-checks/${token}`, {key: null})).body.check.projectName).toBe('harbour-bookings');

    const [row] = await t.db.select().from(stackChecks);
    expect(row.tokenHash).not.toContain(token);
    expect(JSON.stringify(await t.db.select().from(stackChecks))).not.toContain(token);
    const stored = JSON.stringify([await t.db.select().from(stackChecks), await t.db.select().from(stackCheckPackages), await t.db.select().from(stackCheckFindings)]);
    expect(stored).not.toMatch(/priya|198\.51\.100\.23/i);

    const day = 86_400_000;
    await expect(getStackCheck(t.db, token, new Date(row.checkedAt.getTime() + (STACK_CHECK_RESULT_DAYS - 1) * day))).resolves.toBeDefined();
    await expect(getStackCheck(t.db, token, new Date(row.checkedAt.getTime() + STACK_CHECK_RESULT_DAYS * day + 1))).rejects.toThrow(/no longer available/);
    expect((await callApi('', 'GET', '/api/stack-checks/guessed-token', {key: null})).status).toBe(404);
  });

  it('AC4: "Keep watching this" after sign-up makes the checked packages an application in the new workspace, owned by the person', async () => {
    const {token} = (await check(PACKAGE_JSON)).body;
    const {workspaceId} = await createFirstAdmin(t.db, {setupPassword: 'setup-secret', name: 'Morgan Admin', email: 'morgan@example.test', password: 'a long enough password'}, 'setup-secret');
    const session = (await signIn(t.db, {email: 'morgan@example.test', password: 'a long enough password'})).token;

    const kept = await callApi(session, 'POST', `/api/stack-checks/${token}/application`);
    expect(kept.status).toBe(201);
    expect(kept.body.app).toMatchObject({name: 'harbour-bookings', kind: 'in_house', owner: {name: 'Morgan Admin'}});
    const dependencies = (await callApi(session, 'GET', `/api/apps/${kept.body.app.id}/dependencies`)).body.dependencies;
    expect(dependencies.map((dependency: {name: string}) => dependency.name).sort()).toEqual(['@angular/core', 'express', 'harbour-internal-ui', 'lodash', 'twilio', 'vitest', 'xlsx']);

    // Only a person signed in themselves: an API key is refused.
    const key = (await createApiKey(t.db, workspaceId, 'Jobs')).key;
    expect((await callApi(key, 'POST', `/api/stack-checks/${token}/application`)).status).toBe(403);
  });

  it(`AC5: abuse limits: ${STACK_CHECK_DAILY_LIMIT_PER_ADDRESS} checks per visitor per day, a package cap, a time cap, and no address other than GitHub's API is ever fetched`, async () => {
    for (let i = 0; i < STACK_CHECK_DAILY_LIMIT_PER_ADDRESS; i++) {
      expect((await check(PACKAGE_JSON)).status).toBe(201);
    }
    // A forged leading X-Forwarded-For entry does not make a new visitor: the proxy's own last entry counts.
    const refused = await check(PACKAGE_JSON, {[API_HEADER.forwardedFor]: '192.0.2.1, 198.51.100.23'});
    expect(refused.status).toBe(429);
    expect((await check(PACKAGE_JSON, {[API_HEADER.forwardedFor]: '203.0.113.9'})).status).toBe(201);

    const many = JSON.stringify({dependencies: Object.fromEntries(Array.from({length: STACK_CHECK_MAX_PACKAGES + 1}, (_, i) => [`pkg-${i}`, '1.0.0']))});
    const tooMany = await check(many, {[API_HEADER.forwardedFor]: '203.0.113.10'});
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.error).toMatch(/at most 300/);

    const hanging = (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), {once: true}));
    await expect(runPublicStackCheck(t.db, PACKAGE_JSON, '203.0.113.11', {send: hanging, budgetMs: 50})).rejects.toThrow(/took too long/);

    urls.length = 0;
    for (const address of [
      'http://169.254.169.254/latest/meta-data',
      'https://gitlab.com/harbour-digital/harbour-bookings',
      'https://github.com.evil.example/harbour-digital/harbour-bookings',
      'https://user:pass@github.com/harbour-digital/harbour-bookings',
      'http://github.com/harbour-digital/harbour-bookings',
      'https://github.com:8443/harbour-digital/harbour-bookings',
      'https://github.com/harbour-digital/harbour-bookings/blob/main/package.json',
    ]) {
      const answer = await check(address, {[API_HEADER.forwardedFor]: '203.0.113.12'});
      expect(answer.status, address).toBe(400);
    }
    expect(urls).toEqual([]);
  });

  it('security: an IPv6 /64 is one visitor, the hour\'s GitHub reads have their own budget, and a full day adds no new visitor rows', async () => {
    for (let i = 0; i < STACK_CHECK_DAILY_LIMIT_PER_ADDRESS; i++) {
      await runPublicStackCheck(t.db, PACKAGE_JSON, `2001:db8:1:1::${(i + 1).toString(16)}`);
    }
    await expect(runPublicStackCheck(t.db, PACKAGE_JSON, '2001:db8:1:1:ffff:ffff:ffff:ffff')).rejects.toThrow(/free checks today/);
    expect((await check(PACKAGE_JSON, {[API_HEADER.forwardedFor]: '2001:db8:1:2::1'})).status).toBe(201);

    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    const hour = `${STACK_CHECK_GITHUB_HOUR_PREFIX}${String(now.getUTCHours()).padStart(2, '0')}`;
    await t.db.insert(stackCheckRateLimits).values({day, visitor: hour, checks: STACK_CHECK_GITHUB_HOURLY_LIMIT});
    urls.length = 0;
    const busy = await check('https://github.com/harbour-digital/harbour-bookings', {[API_HEADER.forwardedFor]: '203.0.113.20'});
    expect(busy.status).toBe(429);
    expect(busy.body.error).toMatch(/GitHub is busy.*paste your package\.json/);
    expect(urls.filter((url) => url.startsWith(GITHUB_API_URL))).toEqual([]);
    expect((await check(PACKAGE_JSON, {[API_HEADER.forwardedFor]: '203.0.113.20'})).status).toBe(201);

    await t.db.update(stackCheckRateLimits).set({checks: STACK_CHECK_DAILY_LIMIT_TOTAL}).where(eq(stackCheckRateLimits.visitor, STACK_CHECK_ALL_VISITORS));
    const rows = (await t.db.select().from(stackCheckRateLimits)).length;
    expect((await check(PACKAGE_JSON, {[API_HEADER.forwardedFor]: '203.0.113.21'})).status).toBe(429);
    expect(await t.db.select().from(stackCheckRateLimits)).toHaveLength(rows);
  });

  it('security: hostile JSON and a huge file are refused with words, and nothing leaks into the prototype', async () => {
    const hostile = '{"dependencies": {"__proto__": {"polluted": "yes"}, "constructor": "1.0.0"}}';
    expect((await check(hostile)).status).toBe(400);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect((await check('{"dependencies": [1, 2, 3]}')).status).toBe(400);
    expect((await check('{"dependencies": {"a": "1.0.0"')).status).toBe(400);
    const nested = `${'{"a":'.repeat(5000)}1${'}'.repeat(5000)}`;
    expect((await check(nested)).status).toBe(400);

    const huge = JSON.stringify({dependencies: {a: '1.0.0'}, padding: 'x'.repeat(STACK_CHECK_INPUT_MAX_BYTES)});
    const answer = await check(huge);
    expect(answer.status).toBe(400);
    expect(answer.body.error).toMatch(/larger than/);
  });

  it('security: a private or missing repository is refused with words; no address is stored beyond a salted hash for one day, which the daily retention job deletes', async () => {
    const privateRepo = await check('https://github.com/harbour-digital/secret-payroll');
    expect(privateRepo.status).toBe(400);
    expect(privateRepo.body.error).toMatch(/private/);

    const limits = await t.db.select().from(stackCheckRateLimits);
    // Besides the visitor's hash, only the shared counters: everyone's checks of the day and the hour's GitHub reads.
    const shared = (visitor: string) => visitor === STACK_CHECK_ALL_VISITORS || visitor.startsWith(STACK_CHECK_GITHUB_HOUR_PREFIX);
    expect(limits.map((row) => row.visitor).filter((visitor) => !shared(visitor))).toEqual([expect.stringMatching(/^[0-9a-f]{64}$/)]);
    expect(JSON.stringify(limits)).not.toContain('198.51.100.23');

    // The daily retention job deletes earlier days' counts and salts and expired results; today's salt and counts stay.
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    await t.db.insert(stackCheckSalts).values({day: yesterday, salt: 'an-old-salt'});
    await t.db.insert(stackCheckRateLimits).values({day: yesterday, visitor: STACK_CHECK_ALL_VISITORS, checks: 3});
    await t.db.insert(stackChecks).values({id: crypto.randomUUID(), tokenHash: 'expired', checkedAt: new Date(0), expiresAt: new Date(1)});
    const admin = (await createApiKey(t.db, t.workspaceId, 'Daily job')).key;
    const retention = await callApi(admin, 'POST', '/api/retention/apply');
    expect(retention.body.retention.stackCheck).toEqual({stackChecks: 1, stackCheckRateLimits: 1, stackCheckSalts: 1});
    expect((await t.db.select().from(stackCheckSalts)).map((row) => row.day)).toEqual([new Date().toISOString().slice(0, 10)]);
    expect(await t.db.select().from(stackCheckRateLimits)).toHaveLength(limits.length);

    // The next day's first check deletes yesterday's counts and salt.
    const tomorrow = new Date(Date.now() + 86_400_000);
    await runPublicStackCheck(t.db, PACKAGE_JSON, '198.51.100.23', {now: tomorrow});
    expect((await t.db.select().from(stackCheckRateLimits)).every((row) => row.day === tomorrow.toISOString().slice(0, 10))).toBe(true);
    expect(await t.db.select().from(stackCheckSalts)).toHaveLength(1);
  });

  it('edge: OSV.dev not answering fails the check (503) and stores nothing, so no result claims "no known issues" unchecked', async () => {
    useSources({...SOURCES, isOsvDown: true});
    const answer = await check(PACKAGE_JSON);
    expect(answer.status).toBe(503);
    expect(answer.body.error).toMatch(/OSV\.dev/);
    expect(await t.db.select().from(stackChecks)).toEqual([]);
  });

  it('edge: an empty package.json is checked (nothing to fix), and an expired result is deleted by the next check', async () => {
    const empty = await check('{"name": "empty-tool", "dependencies": {}}');
    expect(empty.status).toBe(201);
    expect(empty.body.check).toMatchObject({findings: [], packages: [], nodeVersion: null});

    const later = new Date(Date.now() + (STACK_CHECK_RESULT_DAYS + 1) * 86_400_000);
    await runPublicStackCheck(t.db, PACKAGE_JSON, '198.51.100.23', {now: later});
    expect(await t.db.select().from(stackChecks)).toHaveLength(1);
  });
});
