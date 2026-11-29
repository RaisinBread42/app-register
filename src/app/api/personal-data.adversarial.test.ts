import {beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, MEMBER_ROLE, REMOVED_EMAIL_DOMAIN, REMOVED_PERSON_NAME} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin} from '@/lib/services/users';
import {readStoredZip} from '@/lib/zip';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/**
 * ADV41 (adversarial, [41]) through the handlers: removal blocked by a person someone else added, who may list
 * leavers' emails, and whether another workspace's export holds anything of this one. Fictional data only.
 */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';

describe('ADV41 export and personal data through the API', () => {
  let tokens: {admin: string; member: string; otherAdmin: string};
  let key: string;
  const api = (method: string, url: string, body?: unknown) => callApi(key, method, url, {body});

  beforeEach(async () => {
    t = await createTestDb();
    const first = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP);
    await addUser(t.db, first.workspaceId, {name: 'Riley Member', email: 'riley@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    const other = newId();
    await t.db.insert(workspaces).values({id: other, name: 'Fabrikam', slug: 'fabrikam'});
    await addUser(t.db, other, {name: 'Quinn Admin', email: 'quinn@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    const token = async (email: string) => (await signIn(t.db, {email, password: PASSWORD})).token;
    tokens = {admin: await token('morgan@example.test'), member: await token('riley@example.test'), otherAdmin: await token('quinn@example.test')};
    key = (await createApiKey(t.db, first.workspaceId, 'Admin script')).key;
  });

  it('ADV41-10 a Member who adds a person with the address removed-<leaver id>@removed.invalid stops the Admin from ever removing that leaver (500, name kept)', async () => {
    const blake = (await api('POST', '/api/people', {name: 'Blake Leaver', email: 'blake@example.test'})).body.person;
    await api('PATCH', `/api/people/${blake.id}`, {status: 'left', leftOn: '2026-11-01'});
    // Any signed-in Member may add people; the leaver's id is in every API answer that names them.
    // Decided after the review: the reserved domain is refused for anyone, so the address cannot be taken first.
    const squatter = await callApi(tokens.member, 'POST', '/api/people', {body: {name: 'Not Blake', email: `removed-${blake.id}@${REMOVED_EMAIL_DOMAIN}`}});
    expect(squatter.status).toBe(400);
    const removal = await callApi(tokens.admin, 'POST', `/api/people/${blake.id}/remove-personal-data`);
    const leavers = (await api('GET', '/api/people?status=left')).body.people as {id: string; name: string}[];
    expect({status: removal.status, name: removal.body?.person?.name, stillListed: leavers.some((person) => person.id === blake.id)}).toEqual({status: 200, name: REMOVED_PERSON_NAME, stillListed: false});
  }, 60_000);

  it('ADV41-11 a Member (not an Admin) is refused the list of every leaver with their email (GET /api/people?status=left)', async () => {
    const blake = (await api('POST', '/api/people', {name: 'Blake Leaver', email: 'blake@example.test'})).body.person;
    await api('PATCH', `/api/people/${blake.id}`, {status: 'left', leftOn: '2026-11-01'});
    const asMember = await callApi(tokens.member, 'GET', '/api/people?status=left');
    // The only screen that uses this list is Settings › Data, which is Admin only. Expected value chosen here (REASONED).
    expect({status: asMember.status, body: asMember.body}).toEqual({status: 403, body: {error: expect.any(String)}});
  }, 60_000);

  it('ADV41-12 the export another workspace\'s Admin downloads holds nothing of this workspace (looked for inside the ZIP)', async () => {
    const avery = (await api('POST', '/api/people', {name: 'Avery Owner', email: 'avery@example.test'})).body.person;
    const app = (await api('POST', '/api/apps', {name: 'Contoso CRM', kind: APP_KIND.saas, ownerId: avery.id, renewalDate: '2027-06-30', noticeDeadline: '2027-04-30'})).body.app;
    await api('POST', '/api/notices', {category: 'pricing', severity: 'high', title: 'Price rises 8%', summary: 'From £10 to £10.80.', appIds: [app.id]});
    const theirs = await callApi(tokens.otherAdmin, 'GET', '/api/workspace/export');
    expect(theirs.status).toBe(200);
    const text = readStoredZip(theirs.body).map((entry) => Buffer.from(entry.content).toString('utf8')).join('\n');
    expect([avery.id, app.id, 'Contoso CRM', 'avery@example.test', 'morgan@example.test', 'riley@example.test'].filter((needle) => text.includes(needle))).toEqual([]);
    // Control: this workspace's own Admin sees all of it, and the Member is refused.
    const ours = readStoredZip((await callApi(tokens.admin, 'GET', '/api/workspace/export')).body).map((entry) => Buffer.from(entry.content).toString('utf8')).join('\n');
    expect([avery.id, app.id, 'avery@example.test', 'riley@example.test'].every((needle) => ours.includes(needle))).toBe(true);
    expect((await callApi(tokens.member, 'GET', '/api/workspace/export')).status).toBe(403);
    expect((await callApi(tokens.member, 'POST', '/api/retention/apply')).status).toBe(403);
    expect((await callApi(tokens.member, 'POST', `/api/people/${avery.id}/remove-personal-data`)).status).toBe(403);
  }, 60_000);
});
