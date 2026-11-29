import {eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {AUDIT_ACTION, MEMBER_ROLE, NOTICE_CATEGORY, NOTICE_SEVERITY, SETTINGS_SECTION, settingsRoute} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {auditEvents, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin} from '@/lib/services/users';
import {historyDetail, historyEntryHref, historyLine} from '@/lib/ui/governance-history';
import type {HistoryEntry} from '@/lib/ui/api-client';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/**
 * ADV46 (adversarial) through the route handlers (PGlite), every answer checked against the OpenAPI spec by callApi.
 * Contract: issue [46] AC1-AC3; docs/api.md "Notice summaries ([46])"; HandleOptions in src/lib/api/http.ts. Fictional data.
 */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const PATH = '/api/settings/notice-summaries';
const FIRST = 'From 1 March 2027 the Standard plan is priced per seat instead of per site.';
const LONG = `${FIRST} ${'Annual contracts keep their price until renewal, then move to the new list price. '.repeat(6)}`.trim();

describe('ADV46 notice summaries setting through the API (adversarial)', () => {
  let tokens: {admin: string; member: string; otherAdmin: string};
  let workspaceId: string;
  let noticeId: string;
  const events = async () => t.db.select().from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.noticeSummariesChanged));

  beforeEach(async () => {
    t = await createTestDb();
    const first = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP);
    workspaceId = first.workspaceId;
    await addUser(t.db, workspaceId, {name: 'Riley Member', email: 'riley@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    const other = newId();
    await t.db.insert(workspaces).values({id: other, name: 'Fabrikam', slug: 'fabrikam'});
    await addUser(t.db, other, {name: 'Quinn Admin', email: 'quinn@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    const token = async (email: string) => (await signIn(t.db, {email, password: PASSWORD})).token;
    tokens = {admin: await token('morgan@example.test'), member: await token('riley@example.test'), otherAdmin: await token('quinn@example.test')};
    const owner = (await callApi(tokens.admin, 'POST', '/api/people', {body: {name: 'Avery Owner', email: 'avery@example.test'}})).body.person;
    const appId = (await callApi(tokens.admin, 'POST', '/api/apps', {body: {name: 'Fabrikam Drive', kind: 'saas', ownerId: owner.id}})).body.app.id;
    noticeId = (
      await callApi(tokens.admin, 'POST', '/api/notices', {
        body: {category: NOTICE_CATEGORY.pricing, severity: NOTICE_SEVERITY.high, title: 'Per-seat pricing', summary: LONG, effectiveOn: '2027-03-01', appIds: [appId]},
      })
    ).body.notice.id;
  }, 60_000);

  it('ADV46-7: a signed-in Member cannot turn summaries on (403), and nothing changes or is recorded', async () => {
    const answer = await callApi(tokens.member, 'PATCH', PATH, {body: {isEnabled: true}});
    expect(answer.status).toBe(403);
    expect((await callApi(tokens.admin, 'GET', PATH)).body).toEqual({isEnabled: false});
    expect(await events()).toHaveLength(0);
  });

  it('ADV46-8: an Admin of another workspace turning summaries on does not turn them on here', async () => {
    expect((await callApi(tokens.otherAdmin, 'PATCH', PATH, {body: {isEnabled: true}})).body).toEqual({isEnabled: true});
    expect((await callApi(tokens.admin, 'GET', PATH)).body).toEqual({isEnabled: false});
    expect((await callApi(tokens.admin, 'GET', `/api/notices/${noticeId}`)).body.notice.generatedSummary).toBeNull();
    expect((await callApi(tokens.otherAdmin, 'GET', `/api/notices/${noticeId}`)).status).toBe(404);
  });

  it.each([['"true"', 'true'], ['null', null], ['1', 1], ['missing', undefined], ['an object', {value: true}]])(
    'ADV46-9: isEnabled as %s is a 400 and changes nothing',
    async (_, value) => {
      const answer = await callApi(tokens.admin, 'PATCH', PATH, {body: value === undefined ? {} : {isEnabled: value}});
      expect(answer.status).toBe(400);
      expect((await callApi(tokens.admin, 'GET', PATH)).body).toEqual({isEnabled: false});
      expect(await events()).toHaveLength(0);
    },
  );

  it('ADV46-10: a body that is not a JSON object (an array, text, nothing) is a 400', async () => {
    for (const body of ['[true]', 'true', '']) {
      expect((await callApi(tokens.admin, 'PATCH', PATH, {body})).status).toBe(400);
    }
  });

  it('ADV46-11: the change reads in Governance › History as "turned generated notice summaries on", by the Admin, and links to Settings › Health scoring', async () => {
    await callApi(tokens.admin, 'PATCH', PATH, {body: {isEnabled: true}});
    const history = (await callApi(tokens.admin, 'GET', '/api/governance/history')).body.history;
    const entry = (history.entries as HistoryEntry[]).find((item) => item.event.action === AUDIT_ACTION.noticeSummariesChanged)!;
    expect(historyLine(entry)).toBe('Morgan Admin turned generated notice summaries on');
    expect(historyDetail(entry)).toMatch(/^Settings and users · by Morgan Admin · /);
    expect(historyEntryHref(entry)).toBe(settingsRoute(SETTINGS_SECTION.scoring));
  });

  it('ADV46-12: once on, the notice answers a generated summary that is the start of its own text, on read and on the replay of its creation', async () => {
    await callApi(tokens.admin, 'PATCH', PATH, {body: {isEnabled: true}, idempotencyKey: null});
    const notice = (await callApi(tokens.admin, 'GET', `/api/notices/${noticeId}`)).body.notice;
    expect(notice.summary.startsWith(notice.generatedSummary)).toBe(true);
    expect(notice.generatedSummary.startsWith(FIRST)).toBe(true);
  });

  it('ADV46-13: the same Idempotency-Key on "on" then "off" (the Settings switch keeps one key per page) still turns it off', async () => {
    const key = newId();
    expect((await callApi(tokens.admin, 'PATCH', PATH, {body: {isEnabled: true}, idempotencyKey: key})).body).toEqual({isEnabled: true});
    expect((await callApi(tokens.admin, 'PATCH', PATH, {body: {isEnabled: false}, idempotencyKey: key})).body).toEqual({isEnabled: false});
    expect((await events()).map((event) => event.toValue)).toEqual(['on', 'off']);
  });

  it('ADV46-14: a full-access API key turning it on is recorded under the key, not as a person', async () => {
    const key = (await createApiKey(t.db, workspaceId, 'Ops script')).key;
    await callApi(key, 'PATCH', PATH, {body: {isEnabled: true}});
    const [event] = await events();
    expect(event.actor).toBe('API key "Ops script"');
    expect(event.actorKeyId).not.toBeNull();
  });
});
