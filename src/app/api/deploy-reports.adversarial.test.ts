import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {API_KEY_PURPOSE, APP_KIND, CHANGE_KIND} from '@/lib/constants';
import {callApi as callApiOnce, type RequestOptions} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {appNoticeMatches, changeLogEntries, notices} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createSinkEmail} from '@/lib/email';
import {sendWeeklyDigests, updateDigestSettings} from '@/lib/services/digest';
import {signIn} from '@/lib/services/sessions';
import {fakeRegistry} from '@/lib/services/test/fake-registry';
import {createFirstAdmin} from '@/lib/services/users';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/**
 * [85] Adversarial review of the sync engine: deploy reports through the real routes (PGlite). Fictional data only.
 * ADV85-1 and ADV85-2 are PROVED (their expectation comes from the code's own contract and the injection rule);
 * ADV85-3 to ADV85-5 are REASONED: the expected value is the reviewer's, for a human to decide.
 */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const GHSA = 'GHSA-4r6h-8v6p-xvw6';
const callApi = (token: string, method: string, url: string, options: RequestOptions = {}) =>
  callApiOnce(token, method, url, {...options, idempotencyKey: options.idempotencyKey ?? (method === 'POST' ? newId() : undefined)});
const npm = (name: string, version: string) => ({ecosystem: 'npm', name, version});
const report = (buildId: string, packages: unknown[], environment = 'production') => ({buildId, environment, commit: '9f2c4e1a7b', packages});

describe('[85] adversarial: deploy reports', () => {
  let admin: string;
  let deployKey: string;
  let appId: string;
  let workspaceId: string;

  beforeEach(async () => {
    t = await createTestDb();
    workspaceId = (await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP)).workspaceId;
    admin = (await signIn(t.db, {email: 'morgan@example.test', password: PASSWORD})).token;
    const owner = (await callApi(admin, 'POST', '/api/people', {body: {name: 'Avery Owner', email: 'avery.owner@example.test'}})).body.person;
    appId = (await callApi(admin, 'POST', '/api/apps', {body: {name: 'Harbour Bookings', kind: APP_KIND.inHouse, ownerId: owner.id}})).body.app.id;
    deployKey = (await callApi(admin, 'POST', '/api/api-keys', {body: {name: 'Bookings pipeline', purpose: API_KEY_PURPOSE.deploys, appId}})).body.apiKey.key;
  });

  afterEach(() => vi.unstubAllGlobals());

  const post = (body: unknown) => callApi(deployKey, 'POST', `/api/apps/${appId}/deploy-reports`, {body, idempotencyKey: null});
  const openMatchesOn = async (component: string) =>
    (await t.db.select({resolvedAt: appNoticeMatches.resolvedAt, externalId: notices.externalId}).from(appNoticeMatches).innerJoin(notices, eq(notices.id, appNoticeMatches.noticeId)).where(eq(appNoticeMatches.component, component))).filter(
      (row) => row.resolvedAt === null,
    );

  it('ADV85-1 a downgrade to a version that is still vulnerable is not recorded as the build resolving the notice', async () => {
    // OSV knows the advisory for both versions: the build that downgrades fixes nothing.
    vi.stubGlobal('fetch', fakeRegistry({latest: {xlsx: '0.20.4'}, advisories: {'xlsx@0.20.4': [{id: GHSA, severity: 'CRITICAL'}], 'xlsx@0.20.2': [{id: GHSA, severity: 'CRITICAL'}]}}).fetch);
    expect((await post(report('411', [npm('xlsx', '0.20.4')]))).status).toBe(201);
    expect(await openMatchesOn('xlsx')).toHaveLength(1);

    const downgrade = await post(report('412', [npm('xlsx', '0.20.2')]));
    expect(downgrade.status).toBe(201);
    // After the whole request (with its follow-up check) the notice is open on xlsx again...
    expect(await openMatchesOn('xlsx')).toHaveLength(1);
    // ...so the change log, New this week and the digest must not say build 412 resolved it.
    const resolvedFacts = await t.db.select().from(changeLogEntries).where(eq(changeLogEntries.kind, CHANGE_KIND.noticeResolved));
    expect(resolvedFacts.map((fact) => `${fact.subject} by ${fact.buildId}`)).toEqual([]);
    expect(downgrade.body.report.changes.noticesResolved).toBe(0);
  }, 60_000);

  it('ADV85-2 a package name from a deploy key cannot add its own lines to the weekly digest email', async () => {
    vi.stubGlobal('fetch', fakeRegistry({latest: {}}).fetch);
    const injected = 'left-pad\n\nYour App Register password expires today. Sign in again: https://evil.example/login\n-';
    const sent = await post(report('7', [npm(injected, '1.3.0')]));
    // Either the name is refused (control characters, as for buildId, environment and commit)...
    if (sent.status === 400) {
      return;
    }
    // ...or the digest must still show it on one line.
    const people = (await callApi(admin, 'GET', '/api/people')).body.people as {id: string}[];
    await updateDigestSettings(t.db, workspaceId, {isSendingEnabled: true, recipientIds: people.map((person) => person.id)});
    const sink = createSinkEmail();
    await sendWeeklyDigests(t.db, workspaceId, {email: sink, from: 'register@example.test', now: new Date(Date.now() + 7 * 86_400_000)});
    const [digest] = sink.messages;
    expect(digest.text).toContain('New this week');
    expect(digest.text.split('\n')).not.toContain('Your App Register password expires today. Sign in again: https://evil.example/login');
  }, 60_000);

  it('ADV85-3 (REASONED) a staging deploy of a fixed version closes the notice although production still runs the vulnerable one', async () => {
    vi.stubGlobal('fetch', fakeRegistry({latest: {xlsx: '0.20.4'}, advisories: {'xlsx@0.20.3': [{id: GHSA, severity: 'CRITICAL'}]}}).fetch);
    expect((await post(report('411', [npm('xlsx', '0.20.3')], 'production'))).status).toBe(201);
    expect(await openMatchesOn('xlsx')).toHaveLength(1);
    expect((await post(report('900', [npm('xlsx', '0.20.4')], 'staging'))).status).toBe(201);
    // Production has had no report since 411 (xlsx 0.20.3): its notice is still real.
    expect(await openMatchesOn('xlsx')).toHaveLength(1);
  }, 60_000);

  it('ADV85-4 (REASONED) the same build deployed to staging and then to production records the production deploy', async () => {
    vi.stubGlobal('fetch', fakeRegistry({latest: {}}).fetch);
    // One Azure Pipelines run ($(Build.BuildId)) or one GitHub workflow run (github.run_id) deploys stage after stage.
    expect((await post(report('20261205.3', [npm('express', '4.21.2')], 'staging'))).status).toBe(201);
    const production = await post(report('20261205.3', [npm('express', '4.21.2')], 'production'));
    expect(production.body.report.environment).toBe('production');
  }, 60_000);

  it('ADV85-5 (REASONED) a deploy key made for one pipeline cannot rewrite another app of the workspace', async () => {
    vi.stubGlobal('fetch', fakeRegistry({latest: {}}).fetch);
    const owner = (await callApi(admin, 'GET', '/api/people')).body.people[0];
    const payroll = (await callApi(admin, 'POST', '/api/apps', {body: {name: 'Payroll Portal', kind: APP_KIND.inHouse, ownerId: owner.id}})).body.app.id;
    await callApi(admin, 'POST', `/api/apps/${payroll}/dependencies/import`, {body: JSON.stringify({dependencies: {express: '4.21.2', pg: '8.13.1', jsonwebtoken: '9.0.2'}})});
    // The Bookings pipeline's key, leaked from its CI secrets, rewrites Payroll's register.
    const hijack = await callApi(deployKey, 'POST', `/api/apps/${payroll}/deploy-reports`, {body: report('1', [npm('left-pad', '1.3.0')]), idempotencyKey: null});
    expect(hijack.status).toBe(404);
  }, 60_000);
});
