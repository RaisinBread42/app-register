import {eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, DELIVERY_STATUS, MATCH_STATUS, NOTICE_CATEGORY, NOTICE_SEVERITY} from '@/lib/constants';
import {appNoticeMatches, digestDeliveries} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createSinkEmail, type EmailPort} from '@/lib/email';
import {SYSTEM_ACTOR} from './actor';
import {createApp} from './apps';
import {digestWeek, dryRunWeeklyDigests, getDigestSettings, sendWeeklyDigests, updateDigestSettings} from './digest';
import {enterNotice} from './entered-notices';
import {changeMatchStatus} from './notice-actions';
import {createPerson} from './people';
import {loadDemoData} from './onboarding';

/** [40] The weekly digest: each person's own applications only, no email for an empty week, once per person and week. Fictional data only. */

// Wednesday 25 Nov 2026 in the covered week; the run is on Monday 30 Nov (the week of 23 to 29 Nov is complete).
const IN_WEEK = new Date('2026-11-25T10:00:00Z');
const RUN = new Date('2026-11-30T08:00:00Z');
const FROM = 'register@example.test';
const ACTOR = {name: 'API key "Test"', keyId: null};

describe('[40] weekly digest', () => {
  let t: TestDb;
  let avery: {id: string};
  let blake: {id: string};
  let casey: {id: string};
  let portal: {id: string};

  const notice = (title: string, appId: string, now: Date) =>
    enterNotice(t.db, t.workspaceId, {category: NOTICE_CATEGORY.pricing, severity: NOTICE_SEVERITY.high, title, summary: 'The supplier wrote to us.', effectiveOn: '2027-01-01', sourceUrl: 'https://supplier.example/notice', appIds: [appId]}, ACTOR, now);
  const send = (email: EmailPort = createSinkEmail(), now = RUN) => sendWeeklyDigests(t.db, t.workspaceId, {email, from: FROM, now});

  beforeEach(async () => {
    t = await createTestDb();
    avery = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    blake = await createPerson(t.db, t.workspaceId, {name: 'Blake Owner', email: 'blake@example.test'});
    casey = await createPerson(t.db, t.workspaceId, {name: 'Casey Quiet', email: 'casey@example.test'});
    portal = await createApp(t.db, t.workspaceId, {name: 'Northwind Portal', kind: APP_KIND.saas, ownerId: avery.id, renewalDate: '2027-02-15', noticeDeadline: '2026-12-20'});
    await createApp(t.db, t.workspaceId, {name: 'Ledgerline', kind: APP_KIND.saas, ownerId: blake.id});
    await updateDigestSettings(t.db, t.workspaceId, {isSendingEnabled: true, recipientIds: [avery.id, blake.id, casey.id]});
  });

  it('AC1: each recipient gets their own applications only: new notices, deadlines in 30/60/90 days, and what was handled that week', async () => {
    await notice('Per-seat price rises 8%', portal.id, IN_WEEK);
    const handledId = await notice('Storage plan retired', portal.id, IN_WEEK);
    const [match] = await t.db.select({id: appNoticeMatches.id}).from(appNoticeMatches).where(eq(appNoticeMatches.noticeId, handledId));
    await changeMatchStatus(t.db, t.workspaceId, match.id, {status: MATCH_STATUS.handled, note: 'Moved to the new plan'}, SYSTEM_ACTOR, new Date('2026-11-27T12:00:00Z'));
    const sink = createSinkEmail();
    expect(await send(sink)).toMatchObject({isSendingEnabled: true, week: {start: '2026-11-23', end: '2026-11-29'}, sent: 1});
    const [toAvery] = sink.messages;
    expect(toAvery.to).toEqual(['avery@example.test']);
    expect(toAvery.text).toContain('High: Per-seat price rises 8% (Northwind Portal)');
    expect(toAvery.text).toMatch(/Deadlines in the next 30 days \(1\)\n- 20 Dec 2026: Northwind Portal, notice deadline/);
    expect(toAvery.text).toMatch(/Deadlines in 61 to 90 days \(1\)\n- 15 Feb 2027: Northwind Portal, renewal/);
    expect(toAvery.text).toMatch(/Handled this week \(1\)\n- Storage plan retired \(Northwind Portal\)/);
    expect(toAvery.text).not.toContain('Ledgerline');
  }, 60_000);

  it('AC2: a recipient with nothing to report gets no email, unless the workspace asks for empty digests too', async () => {
    const quiet = await send();
    expect(quiet).toMatchObject({sent: 1, skipped: 2});
    const rows = await t.db.select({personId: digestDeliveries.personId, status: digestDeliveries.status}).from(digestDeliveries);
    expect(rows.find((row) => row.personId === casey.id)?.status).toBe(DELIVERY_STATUS.skipped);

    const other = await createTestDb();
    const dana = await createPerson(other.db, other.workspaceId, {name: 'Dana Quiet', email: 'dana@example.test'});
    await updateDigestSettings(other.db, other.workspaceId, {isSendingEnabled: true, isSentWhenEmpty: true, recipientIds: [dana.id]});
    const sink = createSinkEmail();
    expect(await sendWeeklyDigests(other.db, other.workspaceId, {email: sink, from: FROM, now: RUN})).toMatchObject({sent: 1, skipped: 0});
    expect(sink.messages[0].subject).toContain('nothing new');
  }, 60_000);

  it('AC3: a second run, or a retry, in the same week sends nobody anything twice; a failed send is retried later that week', async () => {
    const failing: EmailPort = {send: vi.fn().mockRejectedValue(Object.assign(new Error('provider down for avery@example.test'), {name: 'ProviderError'}))};
    expect(await send(failing)).toMatchObject({failed: 1});
    const [failed] = await t.db.select().from(digestDeliveries).where(eq(digestDeliveries.personId, avery.id));
    expect({status: failed.status, lastError: failed.lastError}).toEqual({status: DELIVERY_STATUS.failed, lastError: 'ProviderError'});
    const sink = createSinkEmail();
    // Too soon: the wait after the first failure is an hour.
    expect(await send(sink, new Date(RUN.getTime() + 30 * 60_000))).toMatchObject({sent: 0, failed: 0});
    expect(await send(sink, new Date(RUN.getTime() + 2 * 3_600_000))).toMatchObject({sent: 1});
    expect(await send(sink, new Date(RUN.getTime() + 3 * 3_600_000))).toMatchObject({sent: 0, skipped: 0, failed: 0});
    expect(sink.messages.map((message) => message.to[0])).toEqual(['avery@example.test']);
  }, 60_000);

  it('AC3: the week runs Monday to Sunday in the digest time zone, so the same instant can belong to different weeks', () => {
    // Monday 30 Nov 03:00 UTC is still Sunday 29 Nov in New York: its last complete week ended a week earlier.
    const instant = new Date('2026-11-30T03:00:00Z');
    expect(digestWeek(instant, 'UTC')).toEqual({start: '2026-11-23', end: '2026-11-29'});
    expect(digestWeek(instant, 'America/New_York')).toEqual({start: '2026-11-16', end: '2026-11-22'});
    expect(digestWeek(new Date('2026-11-29T23:30:00Z'), 'Pacific/Auckland')).toEqual({start: '2026-11-23', end: '2026-11-29'});
  });

  it('AC3: the dry run lists who the next run would email and why not the others, sending and recording nothing', async () => {
    await notice('Per-seat price rises 8%', portal.id, IN_WEEK);
    const dry = await dryRunWeeklyDigests(t.db, t.workspaceId, RUN);
    expect(dry.week).toEqual({start: '2026-11-23', end: '2026-11-29'});
    expect(dry.plan.map(({name, willSend}) => [name, willSend])).toEqual([
      ['Avery Owner', true],
      ['Blake Owner', false],
      ['Casey Quiet', false],
    ]);
    expect(await t.db.select().from(digestDeliveries)).toEqual([]);
  }, 60_000);

  it('AC4: people opt in and out through the settings; someone taken off gets nothing; nothing is sent while the digest is off', async () => {
    await updateDigestSettings(t.db, t.workspaceId, {recipientIds: [blake.id]});
    expect((await getDigestSettings(t.db, t.workspaceId)).recipientIds).toEqual([blake.id]);
    const sink = createSinkEmail();
    await send(sink);
    expect(sink.messages).toEqual([]);
    await updateDigestSettings(t.db, t.workspaceId, {isSendingEnabled: false, recipientIds: [avery.id]});
    expect(await send(sink, new Date('2026-12-07T08:00:00Z'))).toMatchObject({isSendingEnabled: false, sent: 0});
    await expect(updateDigestSettings(t.db, t.workspaceId, {timeZone: 'Mars/Olympus'})).rejects.toThrow(/IANA time zone/);
  }, 60_000);

  it('nothing is sent while the workspace holds demo data', async () => {
    const demo = await createTestDb();
    await loadDemoData(demo.db, demo.workspaceId, '2026-11-29');
    await demo.client.query(`insert into digest_recipients (workspace_id, person_id) select workspace_id, id from people`);
    await demo.client.query(`update workspaces set digest_sending_enabled = true`);
    const sink = createSinkEmail();
    expect(await sendWeeklyDigests(demo.db, demo.workspaceId, {email: sink, from: FROM, now: RUN})).toMatchObject({isSendingEnabled: false, sent: 0});
    expect(sink.messages).toEqual([]);
  }, 60_000);
});
