import {beforeEach, describe, expect, it, vi} from 'vitest';
import {eq} from 'drizzle-orm';
import {DELIVERY_STATUS, NOTICE_ALERT_STATUS} from '@/lib/constants';
import {addDaysIso} from '@/lib/notice-alerts';
import {createSinkEmail, type EmailMessage, type EmailPort} from '@/lib/email';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {alertDeliveries} from '@/lib/db/schema';
import {archiveApp, createApp, updateApp} from './apps';
import {recordDecision, saveContract} from './contracts';
import {dryRunNoticeAlerts, getNotificationSettings, listDeliveries, sendDueNoticeAlerts, updateNotificationSettings} from './notice-alert-send';
import {listAlerts} from './notice-alerts';
import {createPerson, updatePerson} from './people';

/**
 * ADV35: adversarial tests for [35], kept as regression tests (each failed on 4064dce).
 * Fictional people and example.test addresses only.
 */

// Lets a test run code at the moment a dry run has read the settings but not yet recorded itself.
const hook: {onContractSummaries: null | (() => Promise<void>)} = {onContractSummaries: null};
vi.mock('./contracts', async (importOriginal) => {
  const original = await importOriginal<typeof import('./contracts')>();
  return {
    ...original,
    contractSummaries: async (...args: Parameters<typeof original.contractSummaries>) => {
      const pending = hook.onContractSummaries;
      hook.onContractSummaries = null;
      if (pending) {
        await pending();
      }
      return original.contractSummaries(...args);
    },
  };
});

const TODAY = '2026-06-01';
const NOW = new Date(`${TODAY}T09:00:00Z`);
const HOUR = 3_600_000;
const FROM = 'alerts@example.com';
const ACTOR = {name: 'API key "Test"', keyId: null};

describe('ADV35 deadline alerts, adversarial', () => {
  let t: TestDb;
  let ownerId: string;
  let backupId: string;
  let extraId: string;

  beforeEach(async () => {
    t = await createTestDb();
    hook.onContractSummaries = null;
    ownerId = (await createPerson(t.db, t.workspaceId, {name: 'Ada Owner', email: 'ada.owner@example.test'})).id;
    backupId = (await createPerson(t.db, t.workspaceId, {name: 'Ben Backup', email: 'ben.backup@example.test'})).id;
    extraId = (await createPerson(t.db, t.workspaceId, {name: 'Cleo Lead', email: 'cleo.lead@example.test'})).id;
  });

  async function appDueIn(name: string, days: number, scheduledOn = addDaysIso(TODAY, -100), backup: string | null = backupId) {
    const noticeDeadline = addDaysIso(TODAY, days);
    return createApp(t.db, t.workspaceId, {name, kind: 'saas', ownerId, backupOwnerId: backup, renewalDate: addDaysIso(noticeDeadline, 45), noticeDeadline}, scheduledOn);
  }
  async function turnOn(now = NOW) {
    await dryRunNoticeAlerts(t.db, t.workspaceId, now);
    await updateNotificationSettings(t.db, t.workspaceId, {isSendingEnabled: true});
  }
  const run = (email: EmailPort, now = NOW) => sendDueNoticeAlerts(t.db, t.workspaceId, {email, from: FROM, appUrl: 'http://register.test', now});
  const failing: EmailPort = {send: async () => Promise.reject(Object.assign(new Error('provider down'), {name: 'ProviderError'}))};
  const to = (sink: {messages: EmailMessage[]}, address: string) => sink.messages.filter((message) => message.to.includes(address));
  const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => {});

  it('ADV35-1 AC1: an email the provider accepted is never sent again when recording "sent" hits a transient database error', async () => {
    await appDueIn('Northwind Books', 90);
    await turnOn();
    // The first "sending → sent" write fails once (a dropped connection, a statement timeout); later writes work.
    await t.client.exec(`
      create sequence adv35_sent_writes;
      create function adv35_fail_first_sent() returns trigger language plpgsql as $$
      begin
        if new.status = 'sent' and old.status = 'sending' and nextval('adv35_sent_writes') = 1 then
          raise exception 'terminating connection due to administrator command';
        end if;
        return new;
      end $$;
      create trigger adv35_fail_first_sent before update on alert_deliveries for each row execute function adv35_fail_first_sent();
    `);
    const errors = quiet();
    const sink = createSinkEmail();
    await run(sink);
    await run(sink, new Date(NOW.getTime() + 2 * HOUR));
    errors.mockRestore();
    const perRecipient = ['ada.owner@example.test', 'ben.backup@example.test'].map((address) => to(sink, address).length);
    expect(perRecipient, 'each recipient gets the 90-day reminder once').toEqual([1, 1]);
  });

  it('ADV35-2 AC2: a failed delivery is never retried to a person who has left since it was queued', async () => {
    await appDueIn('Northwind Books', 90);
    await turnOn();
    const errors = quiet();
    await run(failing);
    errors.mockRestore();
    await updatePerson(t.db, t.workspaceId, ownerId, {status: 'left', leftOn: TODAY});
    const sink = createSinkEmail();
    await run(sink, new Date(NOW.getTime() + HOUR));
    expect(to(sink, 'ada.owner@example.test'), 'no reminder to a person who left').toEqual([]);
  });

  it('ADV35-2b AC2: after the backup owner is taken off the recipients (with a new dry run), a failed delivery is not retried to them', async () => {
    await appDueIn('Northwind Books', 90);
    await turnOn();
    const errors = quiet();
    await run(failing);
    errors.mockRestore();
    await updateNotificationSettings(t.db, t.workspaceId, {toBackup: false});
    await turnOn(new Date(NOW.getTime() + HOUR / 2));
    const sink = createSinkEmail();
    await run(sink, new Date(NOW.getTime() + HOUR));
    expect(to(sink, 'ben.backup@example.test'), 'no reminder to someone no longer a recipient').toEqual([]);
  });

  it('ADV35-3: a failed delivery for an app archived since is not sent', async () => {
    const app = await appDueIn('Northwind Books', 90);
    await turnOn();
    const errors = quiet();
    await run(failing);
    errors.mockRestore();
    await archiveApp(t.db, t.workspaceId, app.id);
    const sink = createSinkEmail();
    await run(sink, new Date(NOW.getTime() + HOUR));
    expect(sink.messages, 'no reminder for an archived app').toEqual([]);
  });

  it('ADV35-4 AC3: a failed delivery retried after the deadline moved never emails the old (wrong) deadline', async () => {
    const app = await appDueIn('Northwind Books', 90);
    const oldDeadline = app.noticeDeadline!;
    await turnOn();
    const errors = quiet();
    await run(failing);
    errors.mockRestore();
    const newDeadline = addDaysIso(TODAY, 200);
    await updateApp(t.db, t.workspaceId, app.id, {noticeDeadline: newDeadline, renewalDate: addDaysIso(newDeadline, 45)}, TODAY);
    const sink = createSinkEmail();
    await run(sink, new Date(NOW.getTime() + HOUR));
    expect(sink.messages.filter((message) => message.text.includes(oldDeadline)), `no email quoting the replaced deadline ${oldDeadline}`).toEqual([]);
  });

  it('ADV35-5: once a decision is recorded for the deadline, a failed reminder for it is not retried', async () => {
    const app = await appDueIn('Northwind Books', 90);
    await turnOn();
    const errors = quiet();
    await run(failing);
    errors.mockRestore();
    await recordDecision(t.db, t.workspaceId, app.id, {decision: 'cancel', note: 'Moving to Fabrikam'}, ACTOR, new Date(NOW.getTime() + HOUR / 2));
    const sink = createSinkEmail();
    await run(sink, new Date(NOW.getTime() + HOUR));
    expect(sink.messages, 'no "give notice" reminder after the decision').toEqual([]);
  });

  it('ADV35-6 AC1/AC5: a checkpoint nobody could be sent is not silently marked sent with no delivery to show for it', async () => {
    await appDueIn('Northwind Books', 90, addDaysIso(TODAY, -100), null);
    await updatePerson(t.db, t.workspaceId, ownerId, {status: 'left', leftOn: TODAY});
    await turnOn();
    await run(createSinkEmail());
    const alert = (await listAlerts(t.db, t.workspaceId)).find((row) => row.offsetDays === 90)!;
    const shown = await listDeliveries(t.db, t.workspaceId);
    expect(alert.status === NOTICE_ALERT_STATUS.sent && shown.length === 0, 'a checkpoint marked sent that reached nobody and is visible nowhere').toBe(false);
  });

  it('ADV35-7 Journey D dedupe: switching sending on after a backlog does not send a recipient the same reminder three times in one run', async () => {
    // Deadline 20 days away; its 90, 60 and 30-day checkpoints all came while sending was off (the default).
    await appDueIn('Northwind Books', 20, addDaysIso(TODAY, -100));
    await turnOn();
    const sink = createSinkEmail();
    await run(sink);
    const subjects = to(sink, 'ada.owner@example.test').map((message) => message.subject);
    expect(subjects.length, 'one reminder per recipient per deadline in one run').toBe(1);
  });

  it('ADV35-8: a deadline that passed while sending was off does not trigger three "deadline was" emails per person', async () => {
    await appDueIn('Fabrikam HR', -10, addDaysIso(TODAY, -150));
    await turnOn();
    const sink = createSinkEmail();
    await run(sink);
    const subjects = to(sink, 'ada.owner@example.test').map((message) => message.subject);
    expect(subjects.length, 'at most one email about a deadline already passed').toBeLessThanOrEqual(1);
  });

  it('ADV35-9 AC3: at the daily job time (05:17 UTC) a Los Angeles contract\'s 30-day reminder says 30 days, counted in the contract\'s zone', async () => {
    const app = await createApp(t.db, t.workspaceId, {name: 'Ledgerline', kind: 'saas', ownerId, backupOwnerId: backupId}, '2026-05-15');
    // Deadline 1 Jul 2026, saved on 15 May: only the 30-day checkpoint (1 Jun) is scheduled.
    await saveContract(t.db, t.workspaceId, app.id, {renewalDate: '2026-08-30', noticePeriodDays: 60, timeZone: 'America/Los_Angeles'}, ACTOR, '2026-05-15');
    const jobRun = new Date('2026-06-02T05:17:00Z'); // 22:17 on 1 Jun in Los Angeles
    await turnOn(jobRun);
    const sink = createSinkEmail();
    await run(sink, jobRun);
    const subjects = to(sink, 'ada.owner@example.test').map((message) => message.subject);
    expect(subjects).toEqual(['Cancellation deadline in 30 days: Ledgerline']);
  });

  it('ADV35-10 AC3: a contract saved on a checkpoint day (in its zone) still gets that day\'s reminder', async () => {
    const app = await createApp(t.db, t.workspaceId, {name: 'Ledgerline', kind: 'saas', ownerId, backupOwnerId: backupId}, '2026-05-01');
    // 03:00 UTC on 1 Jun is 20:00 on 31 May in Los Angeles. Deadline 29 Aug: the 90-day checkpoint is 31 May.
    const saved = new Date('2026-06-01T03:00:00Z');
    await saveContract(t.db, t.workspaceId, app.id, {renewalDate: '2026-10-28', noticePeriodDays: 60, timeZone: 'America/Los_Angeles'}, ACTOR, saved.toISOString().slice(0, 10));
    await turnOn(saved);
    const ninety = (await listAlerts(t.db, t.workspaceId)).filter((alert) => alert.offsetDays === 90);
    expect(ninety, 'the 90-day checkpoint (today in the contract\'s zone) is scheduled').toHaveLength(1);
  });

  it('ADV35-11 AC5: a delivery with no tries left does not claim a next try', async () => {
    await appDueIn('Northwind Books', 90);
    await turnOn();
    const errors = quiet();
    for (const hours of [0, 1, 3, 7, 15]) {
      await run(failing, new Date(NOW.getTime() + hours * HOUR));
    }
    const [row] = (await listDeliveries(t.db, t.workspaceId)).filter((delivery) => delivery.recipient === 'Ada Owner');
    const later = await run(failing, new Date(NOW.getTime() + 40 * HOUR));
    errors.mockRestore();
    expect(row.attempts).toBe(5);
    expect(later.failed, 'never tried again').toBe(0);
    expect(row.nextAttemptAt, 'Settings shows "next try <time>" for a delivery that will never be tried').toBeNull();
  });

  it('ADV35-12 AC4: a PATCH that changes the recipients and asks for sending on is refused whole: nothing changes, and no one the dry run did not show is mailed', async () => {
    await appDueIn('Northwind Books', 90);
    await turnOn();
    await expect(updateNotificationSettings(t.db, t.workspaceId, {toBackup: false, extraRecipientIds: [extraId], isSendingEnabled: true})).rejects.toThrow(/dry run first/);
    expect(await getNotificationSettings(t.db, t.workspaceId)).toMatchObject({toBackup: true, extraRecipientIds: [], isSendingEnabled: true});
    const sink = createSinkEmail();
    await run(sink);
    expect(to(sink, 'cleo.lead@example.test'), 'no reminder to a recipient no dry run showed').toEqual([]);
  });

  it('ADV35-13 AC4: a recipient change that lands while a dry run is running does not leave that dry run counting for the new list', async () => {
    await appDueIn('Northwind Books', 90);
    // A second request changes the recipients after the dry run read them and before it recorded itself.
    hook.onContractSummaries = async () => {
      await updateNotificationSettings(t.db, t.workspaceId, {toOwner: false, toBackup: false, extraRecipientIds: [extraId]});
    };
    await dryRunNoticeAlerts(t.db, t.workspaceId, NOW);
    await getNotificationSettings(t.db, t.workspaceId);
    await expect(updateNotificationSettings(t.db, t.workspaceId, {isSendingEnabled: true}), 'sending needs a dry run that showed Cleo').rejects.toThrow(/dry run first/);
  });

  it('ADV35-14 AC2: an extra recipient who leaves does not lock the recipients form (the UI re-sends the saved list)', async () => {
    await updateNotificationSettings(t.db, t.workspaceId, {extraRecipientIds: [extraId]});
    await updatePerson(t.db, t.workspaceId, extraId, {status: 'left', leftOn: TODAY});
    const saved = await getNotificationSettings(t.db, t.workspaceId);
    // What NotificationsSection sends when someone only flips "backup owner" off: the saved list as it is.
    const attempt = updateNotificationSettings(t.db, t.workspaceId, {toOwner: saved.toOwner, toBackup: false, extraRecipientIds: saved.extraRecipientIds});
    await expect(attempt, 'turning the backup owner off still saves').resolves.toMatchObject({toBackup: false});
  });

  it('ADV35-15: the dry run gives a waiting delivery its checkpoint date as dueOn, not the deadline', async () => {
    await appDueIn('Northwind Books', 90);
    await turnOn();
    const errors = quiet();
    await run(failing);
    errors.mockRestore();
    const plan = await dryRunNoticeAlerts(t.db, t.workspaceId, new Date(NOW.getTime() + HOUR));
    expect(plan.map((row) => row.dueOn)).toEqual([TODAY, TODAY]);
  });

  it('ADV35-16: a delivery claim older than 15 minutes is interrupted, but a "sent" row is never downgraded', async () => {
    // Sanity (expected to hold): exactly 15 minutes counts as stale; sent rows untouched.
    await appDueIn('Northwind Books', 90);
    await turnOn();
    await run(createSinkEmail());
    await t.db.update(alertDeliveries).set({status: DELIVERY_STATUS.sending, claimedAt: NOW}).where(eq(alertDeliveries.personId, ownerId));
    const result = await run(createSinkEmail(), new Date(NOW.getTime() + 15 * 60_000));
    expect(result.interrupted).toBe(1);
    const rows = await t.db.select().from(alertDeliveries);
    expect(rows.map((row) => row.status).sort()).toEqual([DELIVERY_STATUS.interrupted, DELIVERY_STATUS.sent]);
  });
});
