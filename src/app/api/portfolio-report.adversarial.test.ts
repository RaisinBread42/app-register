import {eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {ADVISORY_SEVERITY, ADVISORY_SOURCE, API_KEY_SCOPE, APP_KIND, MEMBER_ROLE, PORTFOLIO_CSV_COLUMNS, SCORE_CAUSE} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {parseCsv} from '@/lib/csv';
import {appDependencies} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApiKey} from '@/lib/services/api-keys';
import {createApp} from '@/lib/services/apps';
import {addDependency} from '@/lib/services/dependencies';
import {replaceAdvisories} from '@/lib/services/dependency-advisories';
import {syncAppNotices} from '@/lib/services/notices';
import {loadDemoData} from '@/lib/services/onboarding';
import {createPerson} from '@/lib/services/people';
import {recordScoreChange} from '@/lib/services/score-history';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin} from '@/lib/services/users';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** ADV45: adversarial review of [45] GET /api/reports/portfolio and the snapshot reason, through the handlers (PGlite). Fictional data only. */

const SETUP = 'setup-password-for-tests';
const PASSWORD = 'a long enough password';
const NOW = new Date('2026-11-28T09:00:00Z');
const ADMIN = {name: 'Morgan Admin', keyId: null};

describe('ADV45 portfolio report API', () => {
  let workspaceId: string;

  beforeEach(async () => {
    t = await createTestDb();
    workspaceId = (await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP)).workspaceId;
  });

  /** An app with one checked dependency and one open critical advisory notice. */
  async function appWithOpenNotice(name: string) {
    const owner = await createPerson(t.db, workspaceId, {name: 'Avery Owner', email: `avery-${crypto.randomUUID()}@example.test`});
    const appId = (await createApp(t.db, workspaceId, {name, kind: APP_KIND.inHouse, ownerId: owner.id})).id;
    const dependency = await addDependency(t.db, workspaceId, appId, {name: 'left-pad', currentVersion: '1.0.0'});
    await t.db.update(appDependencies).set({checkedAt: NOW, latestVersion: '1.0.0', checkError: null}).where(eq(appDependencies.id, dependency.id));
    await recordScoreChange(t.db, workspaceId, appId, SCORE_CAUSE.dependencyEdit, NOW);
    await replaceAdvisories(t.db, {id: dependency.id, workspaceId}, ADVISORY_SOURCE.osv, [{id: 'GHSA-aaaa-bbbb-cccc', aliases: [], severity: ADVISORY_SEVERITY.critical, summary: 'Remote code execution'}]);
    await syncAppNotices(t.db, workspaceId, appId, NOW);
    await recordScoreChange(t.db, workspaceId, appId, SCORE_CAUSE.dependencyCheck, new Date('2026-11-28T10:00:00Z'));
    return appId;
  }

  it('ADV45-30 (decided: refused): a Settings key, which gets 403 on the notices (docs/api.md), does not learn which notices are still open through the report', async () => {
    await appWithOpenNotice('Customer Portal');
    const settingsKey = (await createApiKey(t.db, workspaceId, 'Integration', {scopes: [API_KEY_SCOPE.appsRead]})).key;
    expect((await callApi(settingsKey, 'GET', '/api/notices')).status, 'notices are refused to this key').toBe(403);
    expect((await callApi(settingsKey, 'GET', '/api/reports/portfolio')).status).toBe(403);
  });

  it('ADV45-31 (decided): no restricted key opens the report, as with the notices; a full-access key, an Admin and a Member read it', async () => {
    await appWithOpenNotice('Customer Portal');
    const statusFor = async (key: string) => (await callApi(key, 'GET', '/api/reports/portfolio')).status;
    const scoped = async (scope: (typeof API_KEY_SCOPE)[keyof typeof API_KEY_SCOPE]) => (await createApiKey(t.db, workspaceId, `Key ${scope}`, {scopes: [scope]})).key;
    const full = (await createApiKey(t.db, workspaceId, 'Jobs')).key;
    await addUser(t.db, workspaceId, {name: 'Riley Member', email: 'riley@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, ADMIN);
    const member = (await signIn(t.db, {email: 'riley@example.test', password: PASSWORD})).token;
    const admin = (await signIn(t.db, {email: 'morgan@example.test', password: PASSWORD})).token;
    expect({
      appsWrite: await statusFor(await scoped(API_KEY_SCOPE.appsWrite)),
      dependenciesRead: await statusFor(await scoped(API_KEY_SCOPE.dependenciesRead)),
      hostingRead: await statusFor(await scoped(API_KEY_SCOPE.hostingRead)),
      appsRead: await statusFor(await scoped(API_KEY_SCOPE.appsRead)),
      full: await statusFor(full),
      admin: await statusFor(admin),
      member: await statusFor(member),
      none: (await callApi('', 'GET', '/api/reports/portfolio', {key: null})).status,
    }).toEqual({appsWrite: 403, dependenciesRead: 403, hostingRead: 403, appsRead: 403, full: 200, admin: 200, member: 200, none: 401});
  });

  it('ADV45-32: while demo data is loaded the report is refused with the reason (400, as the spec lists), and names no demo person', async () => {
    const demo = await createTestDb();
    await loadDemoData(demo.db, demo.workspaceId, '2026-11-29');
    t = demo;
    const key = (await createApiKey(t.db, t.workspaceId, 'Jobs')).key;
    const report = await callApi(key, 'GET', '/api/reports/portfolio');
    expect([report.status, report.body.error]).toEqual([400, expect.stringMatching(/Demo data is fictional/)]);
  });

  it('ADV45-33: the score history answers a reason on every snapshot, oldest first, and the answer matches the spec', async () => {
    const appId = await appWithOpenNotice('Customer Portal');
    const key = (await createApiKey(t.db, workspaceId, 'Reader', {scopes: [API_KEY_SCOPE.appsRead]})).key;
    const history = await callApi(key, 'GET', `/api/apps/${appId}/score-history`);
    expect(history.status).toBe(200);
    const reasons = (history.body.snapshots as {reason: string}[]).map((row) => row.reason);
    expect(reasons[0]).toMatch(/^First score recorded/);
    expect(reasons.at(-1)).toBe('Dependency check: new: Critical advisory in left-pad 1.0.0 (−10)');
    // The report itself needs a signed-in user or a full-access key (ADV45-30).
    const full = (await createApiKey(t.db, workspaceId, 'Reporting job')).key;
    const rows = parseCsv(String((await callApi(full, 'GET', '/api/reports/portfolio')).body));
    expect(rows[0]).toEqual([...PORTFOLIO_CSV_COLUMNS]);
    expect(rows[1]).toEqual(['Customer Portal', APP_KIND.inHouse, '', '90', 'attention', '1', '1', 'v1', '1']);
  });
});
