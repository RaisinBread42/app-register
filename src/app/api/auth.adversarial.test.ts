import {eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {MEMBER_ROLE} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {appContracts, auditEvents, idempotencyKeys, noticeAlerts, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {sha256Hex} from '@/lib/hash';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin} from '@/lib/services/users';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** [37] Adversarial review, kept as regression tests: what POST /api/users leaves behind and tells another workspace, and who is recorded. Fictional people only. */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';

describe('adversarial: POST /api/users', () => {
  let adminA: string;
  let adminB: string;

  beforeEach(async () => {
    t = await createTestDb();
    const first = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP);
    await addUser(t.db, first.workspaceId, {name: 'Riley Member', email: 'riley@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    const workspaceB = newId();
    await t.db.insert(workspaces).values({id: workspaceB, name: 'Fabrikam', slug: 'fabrikam'});
    await addUser(t.db, workspaceB, {name: 'Blake Admin', email: 'blake@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    adminA = (await signIn(t.db, {email: 'morgan@example.test', password: PASSWORD})).token;
    adminB = (await signIn(t.db, {email: 'blake@example.test', password: PASSWORD})).token;
  });

  it('D8: the starting password is stored only as a scrypt hash, never under a fast unsalted hash an offline guess can check', async () => {
    const body = {name: 'Sam Starter', email: 'sam@example.test', password: 'Summer2026!!', role: MEMBER_ROLE.member};
    expect((await callApi(adminA, 'POST', '/api/users', {body})).status).toBe(201);

    // An attacker who reads idempotency_keys (backup, replica, SQL access) knows name, email and role from `users`;
    // one sha256 per guess then confirms the password.
    const [stored] = await t.db.select({requestHash: idempotencyKeys.requestHash}).from(idempotencyKeys);
    const dictionary = ['Password123!', 'Winter2026!!', 'Summer2026!!', 'Autumn2026!!'];
    const cracked = dictionary.find(
      (guess) => sha256Hex(`POST\n/api/users\n${JSON.stringify({...body, password: guess})}`) === stored.requestHash,
    );
    expect(cracked, 'a sha256 dictionary check recovered the starting password from idempotency_keys.request_hash').toBeUndefined();
  });

  it('AC3: an Admin of workspace B adding an email used in workspace A learns only that it is in use: never whose, where, or their access', async () => {
    const taken = await callApi(adminB, 'POST', '/api/users', {body: {name: 'Probe', email: 'riley@example.test', password: PASSWORD, role: MEMBER_ROLE.member}});
    // Decided: emails are one account each, so "in use" cannot be hidden (see the PR's known limits); nothing more is told.
    expect(taken.status).toBe(400);
    expect(JSON.stringify(taken.body)).not.toMatch(/Riley|Morgan|Obsidian|member/i);
    const users = (await callApi(adminB, 'GET', '/api/users')).body.users as {name: string}[];
    expect(users.map((user) => user.name)).toEqual(['Blake Admin']);
  });
});

describe('adversarial: AC4 actions record the real user', () => {
  let keyA: string;
  let member: {id: string; token: string};
  let appId: string;
  let alertId: string;

  beforeEach(async () => {
    t = await createTestDb();
    const first = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Alex Kim', email: 'alex.admin@example.test', password: PASSWORD}, SETUP);
    // Two people with the same name: names are not unique (actor.ts says so).
    const memberId = await addUser(t.db, first.workspaceId, {name: 'Alex Kim', email: 'alex.member@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    member = {id: memberId, token: (await signIn(t.db, {email: 'alex.member@example.test', password: PASSWORD})).token};
    keyA = (await createApiKey(t.db, first.workspaceId, 'A scripts')).key;
    const person = (await callApi(keyA, 'POST', '/api/people', {body: {name: 'Avery Owner', email: 'avery@example.test'}})).body.person;
    const app = (await callApi(keyA, 'POST', '/api/apps', {body: {name: 'Contoso CRM', kind: 'saas', ownerId: person.id, renewalDate: '2027-06-30', noticeDeadline: '2027-04-30'}})).body.app;
    appId = app.id;
    alertId = (await callApi(keyA, 'GET', `/api/apps/${app.id}`)).body.app.alerts[0].id;
  });

  it('AC4: a Member acknowledging a deadline alert is recorded as that user', async () => {
    const before = await t.db.select().from(auditEvents);
    expect((await callApi(member.token, 'POST', `/api/notice-alerts/${alertId}/acknowledge`)).status).toBe(200);
    const after = await t.db.select().from(auditEvents);
    const [alert] = await t.db.select().from(noticeAlerts).where(eq(noticeAlerts.id, alertId));
    expect(alert.status).toBe('acknowledged');
    const byMember = after.filter((event) => !before.some((old) => old.id === event.id) && event.actorUserId === member.id);
    expect({byMember: byMember.length, acknowledgedById: alert.acknowledgedById}, 'the acknowledgement names no user anywhere').not.toEqual({byMember: 0, acknowledgedById: null});
  });

  it('AC4: a contract saved by a Member records which user saved it, not only a name another user also has', async () => {
    expect((await callApi(member.token, 'POST', `/api/apps/${appId}/contract`, {body: {renewalDate: '2027-09-30', isAutoRenew: true, noticePeriodDays: 30}})).status).toBe(200);
    const history = (await callApi(keyA, 'GET', `/api/apps/${appId}`)).body.app.contractHistory;
    expect(history[0].createdBy).toBe('Alex Kim');
    const [saved] = await t.db.select({userId: appContracts.createdByUserId}).from(appContracts).where(eq(appContracts.id, history[0].id));
    expect(saved.userId).toBe(member.id);
  });
});
