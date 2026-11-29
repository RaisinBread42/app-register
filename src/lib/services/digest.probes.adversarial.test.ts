import {eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, AUDIT_ACTION, DELIVERY_STATUS, MATCH_STATUS, NOTICE_CATEGORY, NOTICE_SEVERITY, PERSON_STATUS} from '@/lib/constants';
import {appNoticeMatches, auditEvents, digestDeliveries} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createSinkEmail, type EmailPort} from '@/lib/email';
import {SYSTEM_ACTOR} from './actor';
import {archiveApp, createApp} from './apps';
import {addDependency} from './dependencies';
import {digestWeek, dryRunWeeklyDigests, getDigestSettings, sendWeeklyDigests, updateDigestSettings} from './digest';
import {enterNotice} from './entered-notices';
import {changeMatchStatus} from './notice-actions';
import {createPerson, updatePerson} from './people';

/**
 * ADV40 probes: attacks on the weekly digest that SURVIVED (every test here passes). Kept as evidence of where the
 * adversarial run hunted. Fictional data only.
 */

const IN_WEEK = new Date('2026-11-25T10:00:00Z');
const RUN = new Date('2026-11-30T08:00:00Z');
const FROM = 'register@example.test';
const ACTOR = {name: 'API key "Test"', keyId: null};

describe('ADV40 probes: week boundaries', () => {
  it('a run exactly at Monday 00:00 covers the week just ended, and one second before covers the week before', () => {
    expect(digestWeek(new Date('2026-11-30T00:00:00Z'), 'UTC')).toEqual({start: '2026-11-23', end: '2026-11-29'});
    expect(digestWeek(new Date('2026-11-29T23:59:59Z'), 'UTC')).toEqual({start: '2026-11-16', end: '2026-11-22'});
  });

  it('far-ahead (Kiritimati, UTC+14) and far-behind (Pago Pago, UTC-11) zones flip weeks at their own Monday 00:00', () => {
    expect(digestWeek(new Date('2026-11-29T09:59:59Z'), 'Pacific/Kiritimati')).toEqual({start: '2026-11-16', end: '2026-11-22'});
    expect(digestWeek(new Date('2026-11-29T10:00:00Z'), 'Pacific/Kiritimati')).toEqual({start: '2026-11-23', end: '2026-11-29'});
    expect(digestWeek(new Date('2026-11-30T10:59:59Z'), 'Pacific/Pago_Pago')).toEqual({start: '2026-11-16', end: '2026-11-22'});
    expect(digestWeek(new Date('2026-11-30T11:00:00Z'), 'Pacific/Pago_Pago')).toEqual({start: '2026-11-23', end: '2026-11-29'});
  });

  it('DST weekends (London spring forward, Auckland, New York fall back) do not shift the Monday', () => {
    // London springs forward Sun 29 Mar 2026 01:00 UTC; Monday 30 Mar 00:00 BST is Sun 29 Mar 23:00 UTC.
    expect(digestWeek(new Date('2026-03-29T23:00:00Z'), 'Europe/London')).toEqual({start: '2026-03-23', end: '2026-03-29'});
    expect(digestWeek(new Date('2026-03-29T22:59:59Z'), 'Europe/London')).toEqual({start: '2026-03-16', end: '2026-03-22'});
    // New York falls back Sun 1 Nov 2026; Monday 2 Nov 00:00 EST is 05:00 UTC.
    expect(digestWeek(new Date('2026-11-02T05:00:00Z'), 'America/New_York')).toEqual({start: '2026-10-26', end: '2026-11-01'});
    // Auckland springs forward Sun 27 Sep 2026; Monday 28 Sep 00:00 NZDT is Sun 27 Sep 11:00 UTC.
    expect(digestWeek(new Date('2026-09-27T11:00:00Z'), 'Pacific/Auckland')).toEqual({start: '2026-09-21', end: '2026-09-27'});
    // A week across a year end.
    expect(digestWeek(new Date('2027-01-04T00:00:00Z'), 'UTC')).toEqual({start: '2026-12-28', end: '2027-01-03'});
  });
});

describe('ADV40 probes: content', () => {
  let t: TestDb;
  let avery: {id: string};
  let blake: {id: string};
  const send = (email: EmailPort = createSinkEmail(), now = RUN) => sendWeeklyDigests(t.db, t.workspaceId, {email, from: FROM, now});
  const section = (text: string, title: string) => text.split('\n\n').find((block) => block.startsWith(title)) ?? '';
  const notice = (title: string, appIds: string[], now: Date) =>
    enterNotice(t.db, t.workspaceId, {category: NOTICE_CATEGORY.pricing, severity: NOTICE_SEVERITY.high, title, summary: 'The supplier wrote to us.', effectiveOn: '2027-01-01', sourceUrl: 'https://supplier.example/notice', appIds}, ACTOR, now);

  beforeEach(async () => {
    t = await createTestDb();
    avery = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    blake = await createPerson(t.db, t.workspaceId, {name: 'Blake Owner', email: 'blake@example.test'});
    await updateDigestSettings(t.db, t.workspaceId, {isSendingEnabled: true, recipientIds: [avery.id, blake.id]});
  });

  it('30/60/90 windows: day 0 and 30 in the first, 31 and 60 in the second, 61 and 90 in the third, 91 and yesterday nowhere', async () => {
    const dates: [string, string][] = [
      ['D-1', '2026-11-29'],
      ['D0', '2026-11-30'],
      ['D30', '2026-12-30'],
      ['D31', '2026-12-31'],
      ['D60', '2027-01-29'],
      ['D61', '2027-01-30'],
      ['D90', '2027-02-28'],
      ['D91', '2027-03-01'],
    ];
    for (const [name, deadline] of dates) {
      await createApp(t.db, t.workspaceId, {name, kind: APP_KIND.saas, ownerId: avery.id, noticeDeadline: deadline}, '2026-11-01');
    }
    const sink = createSinkEmail();
    await send(sink);
    const text = sink.messages[0].text;
    const names = (title: string) => [...section(text, title).matchAll(/: (D-?\d+), notice deadline/g)].map((m) => m[1]);
    expect(names('Deadlines in the next 30 days')).toEqual(['D0', 'D30']);
    expect(names('Deadlines in 31 to 60 days')).toEqual(['D31', 'D60']);
    expect(names('Deadlines in 61 to 90 days')).toEqual(['D61', 'D90']);
    expect(text).not.toContain('D91');
    expect(text).not.toContain('D-1');
  }, 60_000);

  it('scoping: a backup owner gets the app; an owner who is also backup sees it once; other people, archived apps and their notices never leak', async () => {
    const shared = await createApp(t.db, t.workspaceId, {name: 'Shared Desk', kind: APP_KIND.saas, ownerId: blake.id, backupOwnerId: avery.id, noticeDeadline: '2026-12-10'});
    const mineTwice = await createApp(t.db, t.workspaceId, {name: 'Solo Tool', kind: APP_KIND.saas, ownerId: avery.id, backupOwnerId: avery.id, noticeDeadline: '2026-12-11'}).catch(() => null);
    const blakeOnly = await createApp(t.db, t.workspaceId, {name: 'Blake Secret', kind: APP_KIND.saas, ownerId: blake.id, noticeDeadline: '2026-12-12'});
    const archived = await createApp(t.db, t.workspaceId, {name: 'Gone App', kind: APP_KIND.saas, ownerId: avery.id, noticeDeadline: '2026-12-13'});
    await notice('Shared and secret notice', [shared.id, blakeOnly.id], IN_WEEK);
    await notice('Blake only notice', [blakeOnly.id], IN_WEEK);
    await notice('Archived app notice', [archived.id], IN_WEEK);
    await archiveApp(t.db, t.workspaceId, archived.id);
    const sink = createSinkEmail();
    await send(sink);
    const toAvery = sink.messages.find((m) => m.to[0] === 'avery@example.test')!;
    expect(toAvery.text).toContain('Shared and secret notice (Shared Desk)');
    expect(toAvery.text).not.toContain('Blake Secret');
    expect(toAvery.text).not.toContain('Blake only notice');
    expect(toAvery.text).not.toContain('Gone App');
    expect(toAvery.text).not.toContain('Archived app notice');
    if (mineTwice) {
      expect(toAvery.text.match(/Solo Tool, notice deadline/g)).toHaveLength(1);
    }
    expect(sink.messages.every((m) => m.to.length === 1)).toBe(true);
  }, 60_000);

  it('week edges: a notice first seen Sunday 23:59 local is in, Monday 00:00 local is out (Kiritimati); handled after the week is not "handled this week"', async () => {
    await updateDigestSettings(t.db, t.workspaceId, {timeZone: 'Pacific/Kiritimati'});
    const app = await createApp(t.db, t.workspaceId, {name: 'Lagoon Booking', kind: APP_KIND.saas, ownerId: avery.id});
    await notice('Sunday night notice', [app.id], new Date('2026-11-29T09:59:00Z'));
    await notice('Monday morning notice', [app.id], new Date('2026-11-29T10:00:00Z'));
    const early = await notice('Week before notice', [app.id], new Date('2026-11-22T09:59:00Z'));
    const [match] = await t.db.select({id: appNoticeMatches.id}).from(appNoticeMatches).where(eq(appNoticeMatches.noticeId, early));
    await changeMatchStatus(t.db, t.workspaceId, match.id, {status: MATCH_STATUS.handled, note: 'Done'}, SYSTEM_ACTOR, new Date('2026-11-29T10:30:00Z'), '2026-11-29');
    const sink = createSinkEmail();
    // Sunday 29 Nov 11:00 UTC is Monday 30 Nov 01:00 in Kiritimati.
    expect(await send(sink, new Date('2026-11-29T11:00:00Z'))).toMatchObject({week: {start: '2026-11-23', end: '2026-11-29'}});
    const text = sink.messages.find((m) => m.to[0] === 'avery@example.test')!.text;
    expect(text).toContain('Sunday night notice');
    expect(text).not.toContain('Monday morning notice');
    expect(text).not.toContain('Week before notice');
  }, 60_000);

  it('a far-behind zone (Pago Pago) still sees a notice first seen late Sunday local, which is Monday in UTC', async () => {
    await updateDigestSettings(t.db, t.workspaceId, {timeZone: 'Pacific/Pago_Pago'});
    const app = await createApp(t.db, t.workspaceId, {name: 'Reef Ledger', kind: APP_KIND.saas, ownerId: avery.id});
    await notice('Late Sunday notice', [app.id], new Date('2026-11-30T10:30:00Z'));
    const sink = createSinkEmail();
    expect(await send(sink, new Date('2026-12-01T05:17:00Z'))).toMatchObject({week: {start: '2026-11-23', end: '2026-11-29'}});
    expect(sink.messages.find((m) => m.to[0] === 'avery@example.test')!.text).toContain('Late Sunday notice');
  }, 60_000);

  it('people: someone who left is not sent; someone taken off mid-week is not sent; adding them back after a send does not resend', async () => {
    await createApp(t.db, t.workspaceId, {name: 'Avery App', kind: APP_KIND.saas, ownerId: avery.id, noticeDeadline: '2026-12-10'});
    await createApp(t.db, t.workspaceId, {name: 'Blake App', kind: APP_KIND.saas, ownerId: blake.id, noticeDeadline: '2026-12-10'});
    await updatePerson(t.db, t.workspaceId, blake.id, {status: PERSON_STATUS.left, leftOn: '2026-11-27'});
    const sink = createSinkEmail();
    expect(await send(sink)).toMatchObject({sent: 1});
    expect(sink.messages.map((m) => m.to[0])).toEqual(['avery@example.test']);
    await updateDigestSettings(t.db, t.workspaceId, {recipientIds: []});
    await updateDigestSettings(t.db, t.workspaceId, {recipientIds: [avery.id]});
    expect(await send(sink, new Date(RUN.getTime() + 86_400_000))).toMatchObject({sent: 0});
    expect(sink.messages).toHaveLength(1);
  }, 60_000);

  it('a crash between send and record never resends: the claim reads interrupted and the next run skips it', async () => {
    await createApp(t.db, t.workspaceId, {name: 'Avery App', kind: APP_KIND.saas, ownerId: avery.id, noticeDeadline: '2026-12-10'});
    await updateDigestSettings(t.db, t.workspaceId, {recipientIds: [avery.id]});
    // The provider accepts the email, then the process dies before the row is updated: simulated by leaving the claim "sending".
    const sink = createSinkEmail();
    const accepting: EmailPort = {
      send: async (message) => {
        await sink.send(message);
        throw Object.assign(new Error('process killed'), {name: 'Killed'});
      },
    };
    // A thrown error records "failed" (retry), which is what a provider timeout after acceptance would do; the crash
    // case is the row left in "sending":
    await t.client.query(`insert into digest_deliveries (id, workspace_id, person_id, week_start, status, claimed_at) values (gen_random_uuid(), $1, $2, '2026-11-23', 'sending', $3)`, [t.workspaceId, avery.id, RUN.toISOString()]);
    expect(await send(accepting, new Date(RUN.getTime() + 16 * 60_000))).toMatchObject({interrupted: 1, sent: 0, failed: 0});
    expect(await send(accepting, new Date(RUN.getTime() + 5 * 3_600_000))).toMatchObject({sent: 0, failed: 0});
    expect(sink.messages).toHaveLength(0);
    const [row] = await t.db.select().from(digestDeliveries);
    expect(row.status).toBe(DELIVERY_STATUS.interrupted);
  }, 60_000);

  it('settings input abuse: wrong types, unknown zones, offsets and path tricks are 400s; aliases and case resolve; the audit note holds counts only', async () => {
    for (const timeZone of ['', '   ', 'Mars/Olympus', '../../etc/passwd', '+05:30', 'X'.repeat(10_000), 5, null, {}]) {
      await expect(updateDigestSettings(t.db, t.workspaceId, {timeZone})).rejects.toThrow();
    }
    for (const value of ['true', 1, null]) {
      await expect(updateDigestSettings(t.db, t.workspaceId, {isSendingEnabled: value})).rejects.toThrow();
    }
    await expect(updateDigestSettings(t.db, t.workspaceId, {recipientIds: ['not-a-uuid']})).rejects.toThrow();
    await expect(updateDigestSettings(t.db, t.workspaceId, {recipientIds: Array.from({length: 101}, () => avery.id)})).rejects.toThrow();
    const other = await createTestDb();
    const stranger = await createPerson(other.db, other.workspaceId, {name: 'Stranger', email: 'stranger@example.test'});
    await expect(updateDigestSettings(t.db, t.workspaceId, {recipientIds: [stranger.id]})).rejects.toThrow();
    expect((await updateDigestSettings(t.db, t.workspaceId, {timeZone: '  europe/london '})).timeZone).toBe('Europe/London');
    const notes = await t.db.select({note: auditEvents.note}).from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.notificationsChanged));
    expect(notes.every((row) => !/@|Avery|Blake/.test(row.note ?? ''))).toBe(true);
    expect((await getDigestSettings(t.db, t.workspaceId)).recipientIds.sort()).toEqual([avery.id, blake.id].sort());
  }, 60_000);

  it('logs: a failed send logs the delivery id and the error name, never the address in the provider message', async () => {
    await createApp(t.db, t.workspaceId, {name: 'Avery App', kind: APP_KIND.saas, ownerId: avery.id, noticeDeadline: '2026-12-10'});
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing: EmailPort = {send: vi.fn().mockRejectedValue(Object.assign(new Error('mailbox avery@example.test full'), {name: 'ProviderError'}))};
    await send(failing);
    const logged = JSON.stringify(spy.mock.calls);
    spy.mockRestore();
    expect(logged).not.toContain('avery@example.test');
    expect(logged).not.toContain('Avery Owner');
    const rows = await t.db.select({lastError: digestDeliveries.lastError}).from(digestDeliveries);
    expect(JSON.stringify(rows)).not.toContain('@');
  }, 60_000);

  it('stale sources: only the sources my applications rely on, naming only my applications', async () => {
    const mine = await createApp(t.db, t.workspaceId, {name: 'Avery Deps', kind: APP_KIND.saas, ownerId: avery.id});
    const theirs = await createApp(t.db, t.workspaceId, {name: 'Blake Deps', kind: APP_KIND.saas, ownerId: blake.id});
    await addDependency(t.db, t.workspaceId, mine.id, {name: 'left-pad', currentVersion: '1.0.0'});
    await addDependency(t.db, t.workspaceId, theirs.id, {name: 'right-pad', currentVersion: '1.0.0'});
    // The dependency check could not reach npm or OSV for either app.
    await t.client.query(`update app_dependencies set check_error = 'unavailable'`);
    const sink = createSinkEmail();
    await send(sink);
    const toAvery = sink.messages.find((m) => m.to[0] === 'avery@example.test')!.text;
    const stale = section(toAvery, 'Sources out of date');
    expect(stale).toContain('used by Avery Deps');
    expect(toAvery).not.toContain('Blake Deps');
  }, 60_000);

  it('the dry run writes nothing and agrees with the run on a plain week', async () => {
    await createApp(t.db, t.workspaceId, {name: 'Avery App', kind: APP_KIND.saas, ownerId: avery.id, noticeDeadline: '2026-12-10'});
    const dry = await dryRunWeeklyDigests(t.db, t.workspaceId, RUN);
    expect(await t.db.select().from(digestDeliveries)).toEqual([]);
    const sink = createSinkEmail();
    await send(sink);
    expect(dry.plan.filter((row) => row.willSend).map((row) => row.name)).toEqual(['Avery Owner']);
    expect(sink.messages.map((m) => m.to[0])).toEqual(['avery@example.test']);
  }, 60_000);
});
