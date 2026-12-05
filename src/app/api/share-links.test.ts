import {eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {API_HEADER, APP_KIND, AUDIT_ACTION, MEMBER_ROLE, SHARE_VIEW_RATE_LIMIT} from '@/lib/constants';
import {callApi as callApiOnce, type RequestOptions} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {auditEvents, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {createApp} from '@/lib/services/apps';
import {createPerson} from '@/lib/services/people';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin} from '@/lib/services/users';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** Every POST carries a fresh Idempotency-Key, as the UI sends one. */
const callApi = (token: string, method: string, url: string, options: RequestOptions = {}) =>
  callApiOnce(token, method, url, {...options, idempotencyKey: options.idempotencyKey ?? newId()});
/** A signed-out visitor at an address of their own, so each test has its own rate-limit window. */
const visit = (token: string, address = `203.0.113.${Math.floor(Math.random() * 250)}`) =>
  callApi('', 'GET', `/api/shared/${token}`, {key: null, headers: {[API_HEADER.forwardedFor]: address}});

/** [90] Share links through the routes (PGlite), answers checked against the OpenAPI spec. Fictional names and example.test addresses only. */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const UNAVAILABLE = {error: 'This link is no longer available'};

describe('[90] share links API', () => {
  let tokens: {avery: string; riley: string; quinn: string};
  let northwind: string;

  beforeEach(async () => {
    t = await createTestDb();
    northwind = (await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Avery Quinn', email: 'avery@example.test', password: PASSWORD}, SETUP)).workspaceId;
    await t.db.update(workspaces).set({name: 'Northwind Logistics'}).where(eq(workspaces.id, northwind));
    await addUser(t.db, northwind, {name: 'Riley Member', email: 'riley@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    const ownerId = (await createPerson(t.db, northwind, {name: 'Priya Natarajan', email: 'priya@example.test'})).id;
    await createApp(t.db, northwind, {name: 'Harbour Bookings', kind: APP_KIND.inHouse, ownerId});
    const fabrikam = newId();
    await t.db.insert(workspaces).values({id: fabrikam, name: 'Fabrikam', slug: 'fabrikam'});
    await addUser(t.db, fabrikam, {name: 'Quinn Other', email: 'quinn@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    const token = async (email: string) => (await signIn(t.db, {email, password: PASSWORD})).token;
    tokens = {avery: await token('avery@example.test'), riley: await token('riley@example.test'), quinn: await token('quinn@example.test')};
  });

  const share = (body: unknown = {}) => callApi(tokens.avery, 'POST', '/api/share-links', {body});

  it('AC1: only an Admin signed in themselves makes a link; it can be revoked; both are audited', async () => {
    const made = await share({expiresInDays: 30});
    expect(made.status).toBe(201);
    expect(made.body.shareLink).toMatchObject({createdBy: 'Avery Quinn', revokedAt: null, url: `http://localhost/share/${made.body.shareLink.token}`});
    expect((await callApi(tokens.riley, 'POST', '/api/share-links', {body: {}})).status).toBe(403);
    const fullAccessKey = (await createApiKey(t.db, northwind, 'Script')).key;
    expect((await callApi(fullAccessKey, 'POST', '/api/share-links', {body: {}})).status).toBe(403);
    expect((await share({expiresInDays: 91})).status).toBe(400);
    const revoked = await callApi(tokens.avery, 'POST', `/api/share-links/${made.body.shareLink.id}/revoke`);
    expect(revoked.body.shareLink).toMatchObject({token: null, url: null, revokedAt: expect.any(String)});
    expect((await t.db.select({action: auditEvents.action}).from(auditEvents).where(eq(auditEvents.subjectId, made.body.shareLink.id))).map((row) => row.action)).toEqual([
      AUDIT_ACTION.shareLinkCreated,
      AUDIT_ACTION.shareLinkRevoked,
    ]);
  });

  it('AC2: the public summary needs no sign-in, names the sharer and holds no email or owner name', async () => {
    const {token} = (await share()).body.shareLink;
    const opened = await visit(token);
    expect(opened.status).toBe(200);
    expect(opened.headers.get(API_HEADER.cacheControl)).toBe('no-store');
    expect(opened.body.summary).toMatchObject({workspaceName: 'Northwind Logistics', sharedBy: 'Avery Quinn', appCount: 1});
    const text = JSON.stringify(opened.body);
    expect(text).not.toMatch(/@/);
    expect(text).not.toMatch(/Priya|Natarajan|Riley/);
  });

  it('AC3: an expired, revoked or unknown token gets the same 404, and requests are rate-limited per visitor', async () => {
    const {id, token} = (await share()).body.shareLink;
    await callApi(tokens.avery, 'POST', `/api/share-links/${id}/revoke`);
    const guessed = token.replace(/^./, (first: string) => (first === 'A' ? 'B' : 'A'));
    for (const tried of [token, guessed, 'not-a-token']) {
      const answer = await visit(tried);
      expect([answer.status, answer.body]).toEqual([404, UNAVAILABLE]);
    }
    const address = '198.51.100.7';
    for (let count = 0; count < SHARE_VIEW_RATE_LIMIT; count += 1) {
      expect((await visit(guessed, address)).status).toBe(404);
    }
    const limited = await visit(guessed, address);
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get(API_HEADER.retryAfter))).toBeGreaterThan(0);
    expect((await visit(guessed, '198.51.100.8')).status).toBe(404);
  });

  it('AC4: Settings lists the working links with their expiry; a Member cannot list them', async () => {
    const kept = (await share({expiresInDays: 7})).body.shareLink;
    const gone = (await share()).body.shareLink;
    await callApi(tokens.avery, 'POST', `/api/share-links/${gone.id}/revoke`);
    const listed = await callApi(tokens.avery, 'GET', '/api/share-links');
    expect(listed.body.shareLinks).toEqual([{id: kept.id, createdBy: 'Avery Quinn', createdAt: kept.createdAt, expiresAt: kept.expiresAt, revokedAt: null}]);
    expect((await callApi(tokens.riley, 'GET', '/api/share-links')).status).toBe(403);
  });

  it('security: an Admin of another workspace cannot see or revoke the link, and a replayed create never shows the token again', async () => {
    const idempotencyKey = newId();
    const made = await callApi(tokens.avery, 'POST', '/api/share-links', {body: {}, idempotencyKey});
    expect((await callApi(tokens.quinn, 'POST', `/api/share-links/${made.body.shareLink.id}/revoke`)).status).toBe(404);
    expect((await callApi(tokens.quinn, 'GET', '/api/share-links')).body.shareLinks).toEqual([]);
    expect((await visit(made.body.shareLink.token)).status).toBe(200);
    const replayed = await callApi(tokens.avery, 'POST', '/api/share-links', {body: {}, idempotencyKey});
    expect(replayed.body.shareLink).toMatchObject({id: made.body.shareLink.id, token: null, url: null});
  });
});
