import {beforeEach, describe, expect, it, vi} from 'vitest';
import {DELIVERY_STATUS, NOTICE_ALERT_STATUS} from '@/lib/constants';
import {addDaysIso} from '@/lib/notice-alerts';
import {createSinkEmail, type EmailMessage, type EmailPort} from '@/lib/email';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {alertDeliveries} from '@/lib/db/schema';
import {createApp} from './apps';
import {saveContract} from './contracts';
import {dryRunNoticeAlerts, getNotificationSettings, listDeliveries, retryDelivery, sendDueNoticeAlerts, updateNotificationSettings} from './notice-alert-send';
import {listAlerts} from './notice-alerts';
import {createPerson, updatePerson} from './people';

/** [35] Deadline alerts: one delivery per recipient and checkpoint, never twice, never silently lost. */

const TODAY = '2026-06-01';
const NOW = new Date(`${TODAY}T09:00:00Z`);
const FROM = 'alerts@example.com';
const APP_URL = 'http://register.test';
const ACTOR = {name: 'API key "Test"', keyId: null};

describe('deadline alert delivery', () => {
  let t: TestDb;
  let ownerId: string;
  let backupId: string;
  let extraId: string;

  beforeEach(async () => {
    t = await createTestDb();
    ownerId = (await createPerson(t.db, t.workspaceId, {name: 'Ada Owner', email: 'ada.owner@example.test'})).id;
    backupId = (await createPerson(t.db, t.workspaceId, {name: 'Ben Backup', email: 'ben.backup@example.test'})).id;
    extraId = (await createPerson(t.db, t.workspaceId, {name: 'Cleo Lead', email: 'cleo.lead@example.test'})).id;
  });

  /** An app whose cancellation deadline is `days` from TODAY, so the checkpoint `days` before it is due now. */
  async function appDueIn(name: string, days: number) {
    const noticeDeadline = addDaysIso(TODAY, days);
    return createApp(t.db, t.workspaceId, {name, kind: 'saas', ownerId, backupOwnerId: backupId, renewalDate: addDaysIso(noticeDeadline, 45), noticeDeadline}, addDaysIso(TODAY, -100));
  }

  async function turnOn() {
    await dryRunNoticeAlerts(t.db, t.workspaceId, NOW);
    await updateNotificationSettings(t.db, t.workspaceId, {isSendingEnabled: true});
  }

  const run = (email: EmailPort, now = NOW) => sendDueNoticeAlerts(t.db, t.workspaceId, {email, from: FROM, appUrl: APP_URL, now});
  const deliveries = () => t.db.select().from(alertDeliveries);

  it('AC4/AC6: nothing is sent while sending is off; it can only be turned on after a dry run, which lists what would go to whom and sends nothing', async () => {
    await appDueIn('Northwind Books', 90);
    const sink = createSinkEmail();
    expect(await run(sink)).toMatchObject({isSendingEnabled: false, sent: 0});
    await expect(updateNotificationSettings(t.db, t.workspaceId, {isSendingEnabled: true})).rejects.toThrow(/run the dry run first/);

    const plan = await dryRunNoticeAlerts(t.db, t.workspaceId, NOW);
    expect(plan).toEqual([{appId: expect.any(String), appName: 'Northwind Books', deadline: '2026-08-30', offsetDays: 90, dueOn: TODAY, recipients: ['Ada Owner', 'Ben Backup']}]);
    expect(sink.messages).toEqual([]);
    expect(await deliveries()).toEqual([]);
    await updateNotificationSettings(t.db, t.workspaceId, {isSendingEnabled: true});
    expect((await getNotificationSettings(t.db, t.workspaceId)).isSendingEnabled).toBe(true);
  });

  it('AC1: each recipient gets one email per checkpoint, recorded as a delivery; a second run or a concurrent one never sends it again', async () => {
    await appDueIn('Northwind Books', 90);
    await turnOn();
    const sink = createSinkEmail();
    const [first, second] = await Promise.all([run(sink), run(sink)]);
    expect(first.sent + second.sent).toBe(2);
    expect((await run(sink)).sent).toBe(0);
    expect(sink.messages.map((message) => message.to)).toEqual(expect.arrayContaining([['ada.owner@example.test'], ['ben.backup@example.test']]));
    expect(sink.messages).toHaveLength(2);
    expect(sink.messages[0]).toMatchObject({from: FROM, subject: 'Cancellation deadline in 90 days: Northwind Books'});
    expect(sink.messages[0].text).toContain(`${APP_URL}/applications/`);
    const rows = await deliveries();
    expect(rows.map((row) => [row.status, row.attempts])).toEqual([
      [DELIVERY_STATUS.sent, 1],
      [DELIVERY_STATUS.sent, 1],
    ]);
    const alerts = await listAlerts(t.db, t.workspaceId);
    expect(alerts.find((alert) => alert.offsetDays === 90)?.status).toBe(NOTICE_ALERT_STATUS.sent);
  });

  it('AC5: a failed send is recorded with the error name only, retried after a backoff, and no address reaches the logs', async () => {
    await appDueIn('Northwind Books', 90);
    await turnOn();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing: EmailPort = {send: async (message: EmailMessage) => Promise.reject(Object.assign(new Error(`bounced: ${message.to[0]}`), {name: 'SmtpError'}))};
    expect(await run(failing)).toMatchObject({failed: 2, sent: 0});
    const [row] = await deliveries();
    expect(row).toMatchObject({status: DELIVERY_STATUS.failed, attempts: 1, lastError: 'SmtpError'});
    expect(row.nextAttemptAt?.toISOString()).toBe('2026-06-01T10:00:00.000Z');
    expect(JSON.stringify(errors.mock.calls)).not.toMatch(/@example\.test/);
    errors.mockRestore();

    const sink = createSinkEmail();
    expect((await run(sink, new Date('2026-06-01T09:30:00Z'))).sent).toBe(0);
    expect((await run(sink, new Date('2026-06-01T10:00:00Z'))).sent).toBe(2);
    expect((await listDeliveries(t.db, t.workspaceId)).map((delivery) => [delivery.status, delivery.attempts])).toEqual([
      [DELIVERY_STATUS.sent, 2],
      [DELIVERY_STATUS.sent, 2],
    ]);
  });

  it('AC1: a run that stopped between claiming and sending leaves the delivery interrupted, never resent on its own; a person can retry it', async () => {
    await appDueIn('Northwind Books', 90);
    await turnOn();
    const crash: EmailPort = {send: async () => new Promise(() => {})};
    void run(crash);
    await vi.waitFor(async () => expect((await deliveries()).some((row) => row.status === DELIVERY_STATUS.sending)).toBe(true));

    const later = new Date('2026-06-01T09:20:00Z');
    const sink = createSinkEmail();
    const result = await run(sink, later);
    expect(result.interrupted).toBe(1);
    const interrupted = (await listDeliveries(t.db, t.workspaceId)).find((delivery) => delivery.status === DELIVERY_STATUS.interrupted)!;
    expect(interrupted.lastError).toMatch(/may or may not have gone out/);
    expect(sink.messages.filter((message) => message.to[0] === 'ada.owner@example.test')).toHaveLength(0);

    await retryDelivery(t.db, t.workspaceId, interrupted.id);
    expect((await run(sink, later)).sent).toBe(1);
  });

  it('AC2: recipients follow the settings (owner, backup, extra people), active people only; changing them clears the dry run and turns sending off', async () => {
    await appDueIn('Northwind Books', 90);
    await turnOn();
    const settings = await updateNotificationSettings(t.db, t.workspaceId, {toBackup: false, extraRecipientIds: [extraId]});
    expect(settings).toMatchObject({toOwner: true, toBackup: false, extraRecipientIds: [extraId], isSendingEnabled: false, dryRunAt: null});
    await updatePerson(t.db, t.workspaceId, ownerId, {status: 'left', leftOn: TODAY});
    expect((await dryRunNoticeAlerts(t.db, t.workspaceId, NOW))[0].recipients).toEqual(['Cleo Lead']);
    await updateNotificationSettings(t.db, t.workspaceId, {isSendingEnabled: true});
    const sink = createSinkEmail();
    await run(sink);
    expect(sink.messages.map((message) => message.to)).toEqual([['cleo.lead@example.test']]);
    await expect(updateNotificationSettings(t.db, t.workspaceId, {extraRecipientIds: [ownerId]})).rejects.toThrow(/active person/);
  });

  it('AC3: a checkpoint is due when its day comes in the contract\'s time zone, across a DST boundary', async () => {
    // Deadline 8 Apr 2026: its 30-day checkpoint is due on 9 Mar, the day after New York springs forward.
    const app = await createApp(t.db, t.workspaceId, {name: 'Ledgerline', kind: 'saas', ownerId, backupOwnerId: backupId}, '2026-01-01');
    await saveContract(t.db, t.workspaceId, app.id, {renewalDate: '2026-06-07', noticePeriodDays: 60, timeZone: 'America/New_York'}, ACTOR, '2026-01-01');
    await turnOn();
    const sink = createSinkEmail();
    const thirtyDay = async () => (await deliveries()).filter((row) => row.offsetDays === 30).length;
    // 03:30 UTC on 9 Mar is still 8 Mar (23:30 EDT) in New York: the 30-day checkpoint is not due yet.
    await run(sink, new Date('2026-03-09T03:30:00Z'));
    expect(await thirtyDay()).toBe(0);
    await run(sink, new Date('2026-03-09T04:30:00Z'));
    expect(await thirtyDay()).toBe(2);
  });
});
