import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {ACCESS_SOURCE, API_KEY_SCOPE, APP_KIND, AUDIT_ACTION, MEMBER_ROLE, PERSON_STATUS} from '@/lib/constants';
import {callApi as callApiOnce, type RequestOptions} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {auditEvents, people, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin} from '@/lib/services/users';

/** Every POST carries a fresh Idempotency-Key unless the test names one, as the UI's client does. */
const callApi = (token: string, method: string, url: string, options: RequestOptions = {}) =>
  callApiOnce(token, method, url, {...options, idempotencyKey: options.idempotencyKey ?? (method === 'POST' ? newId() : undefined)});

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** [79] Leaver hand-over through the API: how access is recorded, who may change it, and what stays out of logs. Fictional data only. */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const CSV = 'text/csv';

describe('[79] access and leaver hand-over through the API', () => {
  let tokens: {admin: string; member: string; otherAdmin: string};
  let fullKey: string;
  let portal: string;
  let lee: string;
  let avery: string;
  const admin = (method: string, url: string, body?: unknown, headers?: Record<string, string>) => callApi(tokens.admin, method, url, {body, headers});

  beforeEach(async () => {
    t = await createTestDb();
    const first = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP);
    await addUser(t.db, first.workspaceId, {name: 'Riley Member', email: 'riley@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    const other = newId();
    await t.db.insert(workspaces).values({id: other, name: 'Fabrikam', slug: 'fabrikam'});
    await addUser(t.db, other, {name: 'Quinn Admin', email: 'quinn@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    const token = async (email: string) => (await signIn(t.db, {email, password: PASSWORD})).token;
    tokens = {admin: await token('morgan@example.test'), member: await token('riley@example.test'), otherAdmin: await token('quinn@example.test')};
    fullKey = (await createApiKey(t.db, first.workspaceId, 'Inventory script')).key;
    lee = (await admin('POST', '/api/people', {name: 'Lee Leaver', email: 'lee@example.test'})).body.person.id;
    avery = (await admin('POST', '/api/people', {name: 'Avery Owner', email: 'avery@example.test'})).body.person.id;
    portal = (await admin('POST', '/api/apps', {name: 'Customer Portal', kind: APP_KIND.saas, ownerId: lee})).body.app.id;
  }, 60_000);

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('AC2: access is recorded by hand, through the API and from a CSV import; someone not yet in People is added to People', async () => {
    const byHand = await admin('POST', `/api/apps/${portal}/access`, {email: 'casey@example.test', name: 'Casey Contractor', note: 'Admin in the Azure subscription'});
    expect(byHand.status).toBe(201);
    expect(byHand.body.access).toMatchObject({personName: 'Casey Contractor', note: 'Admin in the Azure subscription', source: ACCESS_SOURCE.manual, addedBy: 'Morgan Admin', removedAt: null});
    expect((await t.db.select().from(people).where(eq(people.email, 'casey@example.test')))).toHaveLength(1);
    const byApi = await callApi(fullKey, 'POST', `/api/apps/${portal}/access`, {body: {personId: lee, note: 'Found in Cloudflare'}});
    expect(byApi.body.access).toMatchObject({personName: 'Lee Leaver', source: ACCESS_SOURCE.api});
    const file = 'app_name,person_email,person_name,note\nCustomer Portal,drew@example.test,Drew New,Owner role in Azure\ncustomer portal,lee@example.test,,\n';
    const plan = (await admin('POST', '/api/access/import/dry-run', file, {'content-type': CSV})).body.plan;
    expect(plan.counts).toEqual({create: 1, update: 0, skip: 1, error: 0});
    expect(plan.newPeople).toEqual(['Drew New']);
    const imported = await admin('POST', `/api/access/import?planHash=${plan.planHash}`, file, {'content-type': CSV});
    expect(imported.body.import).toEqual({added: 1, updated: 0, unchanged: 1, removed: 0});
    const list = (await admin('GET', `/api/apps/${portal}/access`)).body.access as {personName: string; source: string}[];
    expect(list.map((row) => [row.personName, row.source])).toEqual([
      ['Casey Contractor', ACCESS_SOURCE.manual],
      ['Lee Leaver', ACCESS_SOURCE.api],
      ['Drew New', ACCESS_SOURCE.csv],
    ]);
  }, 60_000);

  it('a CSV naming an unknown application says which line, and the commit is refused with nothing written', async () => {
    const file = 'app_name,person_email,person_name\nPayroll Cloud,drew@example.test,Drew New\n';
    const plan = (await admin('POST', '/api/access/import/dry-run', file, {'content-type': CSV})).body.plan;
    expect(plan.rows).toEqual([{line: 2, appName: 'Payroll Cloud', personName: 'Drew New', action: 'error', errors: ['No active application is named Payroll Cloud: check the name on Applications']}]);
    const commit = await admin('POST', `/api/access/import?planHash=${plan.planHash}`, file, {'content-type': CSV});
    expect(commit.status).toBe(400);
    expect(await t.db.select().from(people).where(eq(people.email, 'drew@example.test'))).toEqual([]);
  }, 60_000);

  it('AC5: Admins make changes and Members view; another workspace gets 404; every change is in the audit trail; no email appears in a log line', async () => {
    const logged: unknown[] = [];
    for (const method of ['log', 'info', 'warn', 'error'] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void logged.push(args));
    }
    const access = (await admin('POST', `/api/apps/${portal}/access`, {personId: lee})).body.access;
    await admin('PATCH', `/api/people/${lee}`, {status: PERSON_STATUS.left, leftOn: '2020-01-31'});
    const member = (method: string, url: string, body?: unknown) => callApi(tokens.member, method, url, {body});
    const changes: [string, string, unknown][] = [
      ['POST', `/api/apps/${portal}/access`, {email: 'sam@example.test', name: 'Sam New'}],
      ['POST', `/api/apps/${portal}/access/${access.id}/remove`, {reason: 'Leaving'}],
      ['POST', `/api/people/${lee}/hand-over`, {toPersonId: avery}],
      ['POST', '/api/access/import/dry-run', 'app_name,person_email\n'],
    ];
    for (const [method, url, body] of changes) {
      expect((await member(method, url, body)).status, url).toBe(403);
    }
    expect((await member('GET', `/api/apps/${portal}/access`)).status).toBe(200);
    expect((await member('GET', `/api/people/${lee}/footprint`)).body.footprint.access).toHaveLength(1);
    expect((await member('GET', '/api/leavers')).body.leavers).toMatchObject([{name: 'Lee Leaver', owns: 1, activeAccess: 1}]);
    // A restricted key (the register only) cannot read or change who has access: it names people.
    const scoped = (await createApiKey(t.db, t.workspaceId, 'Register only', {scopes: [API_KEY_SCOPE.appsRead, API_KEY_SCOPE.appsWrite]})).key;
    expect((await callApi(scoped, 'GET', `/api/apps/${portal}/access`)).status).toBe(403);

    const other = (method: string, url: string, body?: unknown) => callApi(tokens.otherAdmin, method, url, {body});
    expect((await other('GET', `/api/apps/${portal}/access`)).status).toBe(404);
    expect((await other('POST', `/api/apps/${portal}/access`, {personId: lee})).status).toBe(404);
    expect((await other('POST', `/api/apps/${portal}/access/${access.id}/remove`, {reason: 'Leaving'})).status).toBe(404);
    expect((await other('GET', `/api/people/${lee}/footprint`)).status).toBe(404);
    expect((await other('POST', `/api/people/${lee}/hand-over`, {toPersonId: avery})).status).toBe(404);

    expect((await admin('POST', `/api/apps/${portal}/access/${access.id}/remove`, {reason: 'Leaving'})).status).toBe(200);
    const handed = await admin('POST', `/api/people/${lee}/hand-over`, {toPersonId: avery});
    expect(handed.body.footprint.progress).toEqual({done: 2, total: 2});
    const actions = (await t.db.select({action: auditEvents.action}).from(auditEvents).where(eq(auditEvents.appId, portal))).map((row) => row.action);
    expect(actions).toEqual(expect.arrayContaining([AUDIT_ACTION.accessAdded, AUDIT_ACTION.accessRemoved, AUDIT_ACTION.appOwnerChanged]));
    expect(JSON.stringify(logged)).not.toMatch(/@example\.test/);
  }, 60_000);
});
