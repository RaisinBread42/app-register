import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {and, eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, DELIVERY_MAX_ATTEMPTS, DELIVERY_RETRY_BASE_MINUTES, MATCH_STATUS, NOTICE_CATEGORY, NOTICE_SEVERITY, PERSON_STATUS} from '@/lib/constants';
import {appNoticeMatches, digestDeliveries} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createSinkEmail, type EmailPort} from '@/lib/email';
import {SYSTEM_ACTOR} from './actor';
import {createApp, getApp} from './apps';
import {saveContract} from './contracts';
import {addDependency} from './dependencies';
import {dryRunWeeklyDigests, sendWeeklyDigests, updateDigestSettings} from './digest';
import {enterNotice} from './entered-notices';
import {changeMatchStatus} from './notice-actions';
import {syncAppNotices} from './notices';
import {createPerson, updatePerson} from './people';

/**
 * ADV40: adversarial tests for the weekly digest ([40]). Each test names the contract its expected value comes from.
 * Fictional data only.
 */

// The covered week is Mon 23 to Sun 29 Nov 2026; the run is on Monday 30 Nov.
const IN_WEEK = new Date('2026-11-25T10:00:00Z');
const RUN = new Date('2026-11-30T08:00:00Z');
const FROM = 'register@example.test';
const ACTOR = {name: 'API key "Test"', keyId: null};
const HOUR = 3_600_000;

describe('ADV40 weekly digest: breaking cases', () => {
  let t: TestDb;
  let avery: {id: string};
  let portal: {id: string};

  const notice = (title: string, appId: string, now: Date) =>
    enterNotice(t.db, t.workspaceId, {category: NOTICE_CATEGORY.pricing, severity: NOTICE_SEVERITY.high, title, summary: 'The supplier wrote to us.', effectiveOn: '2027-01-01', sourceUrl: 'https://supplier.example/notice', appIds: [appId]}, ACTOR, now);
  const matchOf = async (noticeId: string) => (await t.db.select({id: appNoticeMatches.id}).from(appNoticeMatches).where(eq(appNoticeMatches.noticeId, noticeId)))[0];
  const send = (email: EmailPort = createSinkEmail(), now = RUN) => sendWeeklyDigests(t.db, t.workspaceId, {email, from: FROM, now});
  const section = (text: string, title: string) => text.split('\n\n').find((block) => block.startsWith(title)) ?? '';

  beforeEach(async () => {
    t = await createTestDb();
    avery = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    portal = await createApp(t.db, t.workspaceId, {name: 'Northwind Portal', kind: APP_KIND.saas, ownerId: avery.id});
    await updateDigestSettings(t.db, t.workspaceId, {isSendingEnabled: true, recipientIds: [avery.id]});
  });

  // Contract: docs/api.md "Daily job: POST /api/digests/send ..., after the deadline reminders" and digest.ts
  // "The run the daily job calls". The daily job is infra/main.bicep's refresh job.
  it('ADV40-1: the deployed daily job posts to /api/digests/send (after the deadline reminders)', () => {
    const bicep = readFileSync(join(process.cwd(), 'infra/main.bicep'), 'utf8');
    const urls = [...bicep.matchAll(/value: 'https:\/\/[^']*?(\/api\/[a-z/-]+)'/g)].map((match) => match[1]);
    expect(urls).toContain('/api/notice-alerts/send');
    expect(urls).toContain('/api/digests/send');
  });

  // Contract: docs/api.md and the digest.ts doc comment say "notices first seen that week and still open"; the repo's own
  // definition of open is OPEN_MATCH_STATUSES = [new, reviewing] ("Statuses that still need someone's attention"),
  // which the inbox's Open view uses. A snoozed notice is not open.
  it('ADV40-2: a notice first seen this week and snoozed is not listed as a new open notice', async () => {
    const id = await notice('Per-seat price rises 8%', portal.id, IN_WEEK);
    const match = await matchOf(id);
    await changeMatchStatus(t.db, t.workspaceId, match.id, {status: MATCH_STATUS.snoozed, note: 'Waiting for the supplier call', snoozedUntil: '2027-01-15'}, SYSTEM_ACTOR, new Date('2026-11-26T09:00:00Z'), '2026-11-26');
    const sink = createSinkEmail();
    // Parked with a reason, it is not news: with nothing else to report the week is empty, so no email goes out.
    expect(await send(sink)).toMatchObject({sent: 0, skipped: 1});
    expect(sink.messages).toEqual([]);
  }, 60_000);

  // Contract: digest.ts dryRunWeeklyDigests "What the next run would send to whom"; docs/api.md "Dry run: who the next
  // run would email". After DELIVERY_MAX_ATTEMPTS failures the run never sends that week again.
  it('ADV40-3: once a digest has failed the maximum number of times, the dry run does not promise to send it', async () => {
    await notice('Per-seat price rises 8%', portal.id, IN_WEEK);
    const failing: EmailPort = {send: vi.fn().mockRejectedValue(Object.assign(new Error('down'), {name: 'ProviderError'}))};
    let at = RUN.getTime();
    for (let attempt = 1; attempt <= DELIVERY_MAX_ATTEMPTS; attempt++) {
      expect(await send(failing, new Date(at))).toMatchObject({failed: 1});
      at += DELIVERY_RETRY_BASE_MINUTES * 2 ** (attempt - 1) * 60_000 + 1;
    }
    const later = new Date(RUN.getTime() + 30 * HOUR);
    const dry = await dryRunWeeklyDigests(t.db, t.workspaceId, later);
    const sink = createSinkEmail();
    const run = await send(sink, later);
    expect({dryRunSays: dry.plan[0].willSend, runSent: run.sent}).toEqual({dryRunSays: run.sent > 0, runSent: run.sent});
  }, 60_000);

  // Contract: ContractSummary.isDeadlinePassed "The deadline's day is over in the contract's time zone (lists use this,
  // not the UTC date)" and contract-dates.ts "The time zone decides only when a date has passed: at the end of that day
  // in the contract's zone". A deadline already passed there is not a deadline "in the next 30 days".
  it('ADV40-4a: a cancellation deadline already passed in the contract time zone is not listed as upcoming', async () => {
    const app = await createApp(t.db, t.workspaceId, {name: 'Kauri Payroll', kind: APP_KIND.saas, ownerId: avery.id, renewalDate: '2027-01-30', noticeDeadline: '2026-11-30'});
    await saveContract(t.db, t.workspaceId, app.id, {timeZone: 'Pacific/Auckland'}, ACTOR, '2026-11-29');
    // 30 Nov 12:00 UTC is 1 Dec 01:00 in Auckland: the deadline's day is over there. The digest's own zone is UTC.
    const at = new Date('2026-11-30T12:00:00Z');
    expect((await getApp(t.db, t.workspaceId, app.id)).contract?.cancellationDeadline).toBe('2026-11-30');
    const sink = createSinkEmail();
    await send(sink, at);
    expect(section(sink.messages[0]?.text ?? '', 'Deadlines in the next 30 days')).not.toContain('Kauri Payroll, notice deadline');
  }, 60_000);

  it('ADV40-4b: a cancellation deadline still open in the contract time zone (its last day) is listed', async () => {
    const app = await createApp(t.db, t.workspaceId, {name: 'Redwood CRM', kind: APP_KIND.saas, ownerId: avery.id, renewalDate: '2027-01-29', noticeDeadline: '2026-11-29'});
    await saveContract(t.db, t.workspaceId, app.id, {timeZone: 'America/Los_Angeles'}, ACTOR, '2026-11-28');
    await updateDigestSettings(t.db, t.workspaceId, {timeZone: 'Pacific/Auckland'});
    // Mon 30 Nov 05:17 UTC (the daily job's time): Monday 18:17 in Auckland, still Sunday 29 Nov 21:17 in Los Angeles.
    const at = new Date('2026-11-30T05:17:00Z');
    const sink = createSinkEmail();
    await send(sink, at);
    expect(section(sink.messages[0]?.text ?? '', 'Deadlines in the next 30 days')).toContain('29 Nov 2026: Redwood CRM, notice deadline');
  }, 60_000);
});

/**
 * REASONED cases: nothing in the criteria or the code's contract decides them; the expected value is the tester's pick.
 * Each names the decision a human must make.
 */
describe('ADV40 weekly digest: undecided cases (expected value picked by the tester)', () => {
  let t: TestDb;
  let avery: {id: string};
  let portal: {id: string};
  const send = (email: EmailPort = createSinkEmail(), now = RUN) => sendWeeklyDigests(t.db, t.workspaceId, {email, from: FROM, now});
  const section = (text: string, title: string) => text.split('\n\n').find((block) => block.startsWith(title)) ?? '';

  beforeEach(async () => {
    t = await createTestDb();
    avery = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    portal = await createApp(t.db, t.workspaceId, {name: 'Northwind Portal', kind: APP_KIND.saas, ownerId: avery.id});
    await updateDigestSettings(t.db, t.workspaceId, {isSendingEnabled: true, recipientIds: [avery.id]});
  });

  // Decision: is a notice that was handled before and is open again this week (reopened by a person or by its source)
  // news for the digest? Today it is in neither "New notices" (first seen weeks ago) nor "Handled this week".
  it('ADV40-R1: a notice reopened this week appears somewhere in the digest', async () => {
    const id = await enterNotice(t.db, t.workspaceId, {category: NOTICE_CATEGORY.pricing, severity: NOTICE_SEVERITY.critical, title: 'Licence terms change', summary: 'The supplier wrote to us.', effectiveOn: '2027-01-01', sourceUrl: 'https://supplier.example/terms', appIds: [portal.id]}, ACTOR, new Date('2026-11-02T10:00:00Z'));
    const [match] = await t.db.select({id: appNoticeMatches.id}).from(appNoticeMatches).where(eq(appNoticeMatches.noticeId, id));
    await changeMatchStatus(t.db, t.workspaceId, match.id, {status: MATCH_STATUS.handled, note: 'Signed the new terms'}, SYSTEM_ACTOR, new Date('2026-11-04T10:00:00Z'), '2026-11-04');
    await changeMatchStatus(t.db, t.workspaceId, match.id, {status: MATCH_STATUS.new}, SYSTEM_ACTOR, new Date('2026-11-25T10:00:00Z'), '2026-11-25');
    const sink = createSinkEmail();
    const run = await send(sink);
    expect(run.sent).toBe(1);
    expect(sink.messages[0]?.text ?? '').toContain('Licence terms change');
  }, 60_000);

  // Decision: one notice matched on two components of the same application (two dependencies with the same advisory) is
  // one notice. Today the digest prints two identical lines and counts "2 new notices" in the subject.
  it('ADV40-R2: one notice on one application is listed once, however many of its components it matched', async () => {
    await addDependency(t.db, t.workspaceId, portal.id, {name: 'left-pad', currentVersion: '1.0.0', vulnerabilities: ['CVE-2026-0101']});
    await addDependency(t.db, t.workspaceId, portal.id, {name: 'right-pad', currentVersion: '1.0.0', vulnerabilities: ['CVE-2026-0101']});
    await syncAppNotices(t.db, t.workspaceId, portal.id, IN_WEEK, '2026-11-25');
    const matches = await t.db.select({component: appNoticeMatches.component}).from(appNoticeMatches).where(and(eq(appNoticeMatches.workspaceId, t.workspaceId), eq(appNoticeMatches.appId, portal.id)));
    expect(matches).toHaveLength(2);
    const sink = createSinkEmail();
    await send(sink);
    const [message] = sink.messages;
    expect(section(message.text, 'New notices')).toMatch(/^New notices, or back in the queue \(1\)/);
    expect(message.subject).toContain('1 new notice,');
  }, 60_000);

  // Decision: when someone who left comes back, are they on the digest again without anyone opting them in? Today the
  // old row in digest_recipients silently re-subscribes them (unless an Admin happened to save the list meanwhile).
  it('ADV40-R3 (decided in D16): someone who left gets nothing; back as active, they are on the list again, as with the deadline-reminder recipients', async () => {
    await enterNotice(t.db, t.workspaceId, {category: NOTICE_CATEGORY.pricing, severity: NOTICE_SEVERITY.high, title: 'Price rises', summary: 'The supplier wrote to us.', effectiveOn: '2027-01-01', sourceUrl: 'https://supplier.example/notice', appIds: [portal.id]}, ACTOR, IN_WEEK);
    const blake = await createPerson(t.db, t.workspaceId, {name: 'Blake Backup', email: 'blake@example.test'});
    await updateDigestSettings(t.db, t.workspaceId, {recipientIds: [avery.id, blake.id]});
    await updatePerson(t.db, t.workspaceId, blake.id, {status: PERSON_STATUS.left, leftOn: '2026-11-10'});
    expect((await dryRunWeeklyDigests(t.db, t.workspaceId, RUN)).plan.map((row) => row.name)).toEqual(['Avery Owner']);
    await updatePerson(t.db, t.workspaceId, blake.id, {status: PERSON_STATUS.active});
    expect(await t.db.select({personId: digestDeliveries.personId}).from(digestDeliveries)).toEqual([]);
    expect((await dryRunWeeklyDigests(t.db, t.workspaceId, RUN)).plan.map((row) => row.name)).toEqual(['Avery Owner', 'Blake Backup']);
  }, 60_000);
});
