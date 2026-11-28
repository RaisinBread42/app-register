import {and, asc, desc, eq, inArray, lte, or, sql} from 'drizzle-orm';
import {alias} from 'drizzle-orm/pg-core';
import {
  DELIVERY_ERROR_MAX_LENGTH,
  DELIVERY_LIST_LIMIT,
  DELIVERY_MAX_ATTEMPTS,
  DELIVERY_RETRY_BASE_MINUTES,
  DELIVERY_STALE_MINUTES,
  DELIVERY_STATUS,
  ENV,
  NOTICE_ALERT_STATUS,
  PERSON_STATUS,
  PRODUCT_NAME,
  appRoute,
  type DeliveryStatus,
} from '@/lib/constants';
import {daysBetween, todayIn} from '@/lib/contract-dates';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {alertDeliveries, alertRecipients, apps, noticeAlerts, people, workspaces} from '@/lib/db/schema';
import type {EmailPort} from '@/lib/email';
import {addDaysIso} from '@/lib/notice-alerts';
import {activeAppsIn} from './app-scope';
import {contractSummaries} from './contracts';
import {NotFoundError, ValidationError} from './errors';

/**
 * [35] Deadline alerts (Journey D): 90, 60 and 30 days before each cancellation deadline.
 *
 * A run (the daily job) does three things, only while sending is on:
 * 1. A `sending` claim older than DELIVERY_STALE_MINUTES is a run that stopped mid-send:
 *    it becomes `interrupted` and is never resent on its own (it may have gone out).
 * 2. Every scheduled alert that is due *in its contract's time zone* gets one delivery per
 *    recipient. The delivery key (app, deadline, checkpoint, person) is unique, so a retry
 *    or a concurrent run never queues it twice.
 * 3. Each pending delivery, and each failed one whose wait is over, is claimed and sent.
 *    A failure stores the error's name (never an address) and waits 1, 2, 4, 8 hours.
 * A dry run lists what the next run would send, sending nothing. Sending can only be
 * turned on after a dry run since the recipients last changed.
 */

export type SendOptions = {email: EmailPort; from: string; appUrl?: string; now?: Date};
export type SendResult = {isSendingEnabled: boolean; queued: number; sent: number; failed: number; interrupted: number};

export type NotificationSettings = {
  toOwner: boolean;
  toBackup: boolean;
  /** People who get every alert besides each app's owner and backup. */
  extraRecipientIds: string[];
  isSendingEnabled: boolean;
  dryRunAt: Date | null;
};

export type PlannedEmail = {appId: string; appName: string; deadline: string; offsetDays: number; dueOn: string; recipients: string[]};

export type DeliveryView = {
  id: string;
  appId: string;
  appName: string;
  recipient: string;
  deadline: string;
  offsetDays: number;
  status: DeliveryStatus;
  attempts: number;
  lastError: string | null;
  nextAttemptAt: Date | null;
  sentAt: Date | null;
  createdAt: Date;
};

const owner = alias(people, 'owner');
const backup = alias(people, 'backup');

export async function getNotificationSettings(db: AppDatabase, workspaceId: string): Promise<NotificationSettings> {
  const [row] = await db
    .select({toOwner: workspaces.alertsToOwner, toBackup: workspaces.alertsToBackup, isSendingEnabled: workspaces.alertsSendingEnabled, dryRunAt: workspaces.alertsDryRunAt})
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId));
  const extra = await db.select({personId: alertRecipients.personId}).from(alertRecipients).where(eq(alertRecipients.workspaceId, workspaceId));
  return {...row, extraRecipientIds: extra.map((entry) => entry.personId)};
}

/**
 * Changes who gets alerts and whether they are sent. Changing the recipients clears the
 * dry run, so sending can only be turned on after one that shows the new list.
 */
export async function updateNotificationSettings(
  db: AppDatabase,
  workspaceId: string,
  input: {toOwner?: unknown; toBackup?: unknown; extraRecipientIds?: unknown; isSendingEnabled?: unknown},
): Promise<NotificationSettings> {
  for (const key of ['toOwner', 'toBackup', 'isSendingEnabled'] as const) {
    if (input[key] !== undefined && typeof input[key] !== 'boolean') {
      throw new ValidationError(`${key}: true or false`);
    }
  }
  const extra = input.extraRecipientIds;
  if (extra !== undefined && !(Array.isArray(extra) && extra.every((id) => typeof id === 'string'))) {
    throw new ValidationError('extraRecipientIds: a list of person ids');
  }
  return db.transaction(async (tx) => {
    const current = await getNotificationSettings(tx, workspaceId);
    const isRecipientsChanged =
      (input.toOwner !== undefined && input.toOwner !== current.toOwner) ||
      (input.toBackup !== undefined && input.toBackup !== current.toBackup) ||
      (extra !== undefined && [...new Set(extra as string[])].sort().join() !== [...current.extraRecipientIds].sort().join());
    const dryRunAt = isRecipientsChanged ? null : current.dryRunAt;
    if (input.isSendingEnabled === true && !current.isSendingEnabled && dryRunAt === null) {
      throw new ValidationError('Sending: run the dry run first, to see what would be sent to whom');
    }
    if (extra !== undefined) {
      const ids = [...new Set(extra as string[])];
      const active = ids.length
        ? await tx.select({id: people.id}).from(people).where(and(eq(people.workspaceId, workspaceId), inArray(people.id, ids), eq(people.status, PERSON_STATUS.active)))
        : [];
      if (active.length !== ids.length) {
        throw new ValidationError('extraRecipientIds: every recipient must be an active person in this workspace');
      }
      await tx.delete(alertRecipients).where(eq(alertRecipients.workspaceId, workspaceId));
      if (ids.length) {
        await tx.insert(alertRecipients).values(ids.map((personId) => ({workspaceId, personId})));
      }
    }
    await tx
      .update(workspaces)
      .set({
        alertsToOwner: (input.toOwner as boolean | undefined) ?? current.toOwner,
        alertsToBackup: (input.toBackup as boolean | undefined) ?? current.toBackup,
        alertsSendingEnabled: (input.isSendingEnabled as boolean | undefined) ?? (isRecipientsChanged ? false : current.isSendingEnabled),
        alertsDryRunAt: dryRunAt,
      })
      .where(eq(workspaces.id, workspaceId));
    return getNotificationSettings(tx, workspaceId);
  });
}

type DueAlert = {id: string; appId: string; appName: string; deadline: string; offsetDays: number; dueOn: string; ownerId: string; backupId: string | null};

/** Scheduled alerts on active apps whose day has come in their contract's time zone. */
async function dueAlerts(db: AppDatabase, workspaceId: string, now: Date): Promise<DueAlert[]> {
  // A day ahead of UTC covers every zone; each alert is then checked against its own zone.
  const rows = await db
    .select({
      id: noticeAlerts.id,
      appId: noticeAlerts.appId,
      appName: apps.name,
      deadline: noticeAlerts.noticeDeadline,
      offsetDays: noticeAlerts.offsetDays,
      dueOn: noticeAlerts.dueOn,
      ownerId: apps.ownerId,
      backupId: apps.backupOwnerId,
    })
    .from(noticeAlerts)
    .innerJoin(apps, and(eq(apps.id, noticeAlerts.appId), eq(apps.workspaceId, noticeAlerts.workspaceId)))
    .where(and(eq(noticeAlerts.workspaceId, workspaceId), eq(noticeAlerts.status, NOTICE_ALERT_STATUS.scheduled), lte(noticeAlerts.dueOn, addDaysIso(utcDate(now), 1)), activeAppsIn(workspaceId)))
    .orderBy(asc(noticeAlerts.dueOn), asc(apps.name), asc(noticeAlerts.offsetDays));
  const contracts = await contractSummaries(db, workspaceId, [...new Set(rows.map((row) => row.appId))], now);
  return rows.filter((row) => row.dueOn <= todayIn(contracts.get(row.appId)?.timeZone ?? 'UTC', now));
}

/** Who an alert goes to: the owner and backup (as the settings say) and the extra recipients, active people only, each once. */
async function recipientsOf(db: AppDatabase, workspaceId: string, alert: DueAlert, settings: NotificationSettings): Promise<{id: string; name: string}[]> {
  const ids = [...new Set([...(settings.toOwner ? [alert.ownerId] : []), ...(settings.toBackup && alert.backupId ? [alert.backupId] : []), ...settings.extraRecipientIds])];
  if (ids.length === 0) {
    return [];
  }
  return db
    .select({id: people.id, name: people.name})
    .from(people)
    .where(and(eq(people.workspaceId, workspaceId), inArray(people.id, ids), eq(people.status, PERSON_STATUS.active)))
    .orderBy(asc(people.name));
}

const utcDate = (now: Date) => now.toISOString().slice(0, 10);

const deliveryKey = (alert: Pick<DueAlert, 'appId' | 'deadline' | 'offsetDays'>, personId: string) => `${alert.appId}:${alert.deadline}:${alert.offsetDays}:${personId}`;

/** What the next run would send, sending nothing; records that a dry run was done. */
export async function dryRunNoticeAlerts(db: AppDatabase, workspaceId: string, now = new Date()): Promise<PlannedEmail[]> {
  const settings = await getNotificationSettings(db, workspaceId);
  const plan: PlannedEmail[] = [];
  for (const alert of await dueAlerts(db, workspaceId, now)) {
    const recipients = await recipientsOf(db, workspaceId, alert, settings);
    plan.push({appId: alert.appId, appName: alert.appName, deadline: alert.deadline, offsetDays: alert.offsetDays, dueOn: alert.dueOn, recipients: recipients.map((person) => person.name)});
  }
  const waiting = await db
    .select({appId: alertDeliveries.appId, appName: apps.name, deadline: alertDeliveries.deadline, offsetDays: alertDeliveries.offsetDays, recipient: people.name})
    .from(alertDeliveries)
    .innerJoin(apps, eq(apps.id, alertDeliveries.appId))
    .innerJoin(people, eq(people.id, alertDeliveries.personId))
    .where(and(eq(alertDeliveries.workspaceId, workspaceId), retryableNow(now)));
  for (const row of waiting) {
    plan.push({appId: row.appId, appName: row.appName, deadline: row.deadline, offsetDays: row.offsetDays, dueOn: row.deadline, recipients: [row.recipient]});
  }
  await db.update(workspaces).set({alertsDryRunAt: now}).where(eq(workspaces.id, workspaceId));
  return plan;
}

/** Pending deliveries, and failed ones whose wait is over with tries left. */
function retryableNow(now: Date) {
  return or(
    eq(alertDeliveries.status, DELIVERY_STATUS.pending),
    and(eq(alertDeliveries.status, DELIVERY_STATUS.failed), lte(alertDeliveries.nextAttemptAt, now), sql`${alertDeliveries.attempts} < ${DELIVERY_MAX_ATTEMPTS}`),
  );
}

/** Queues each due alert's deliveries and marks the alert sent, in one transaction per alert. */
async function queueDueAlerts(db: AppDatabase, workspaceId: string, settings: NotificationSettings, now: Date): Promise<number> {
  let queued = 0;
  for (const alert of await dueAlerts(db, workspaceId, now)) {
    const recipients = await recipientsOf(db, workspaceId, alert, settings);
    queued += await db.transaction(async (tx) => {
      const claimed = await tx
        .update(noticeAlerts)
        .set({status: NOTICE_ALERT_STATUS.sent, sentAt: now})
        .where(and(eq(noticeAlerts.id, alert.id), eq(noticeAlerts.status, NOTICE_ALERT_STATUS.scheduled)))
        .returning({id: noticeAlerts.id});
      if (claimed.length === 0 || recipients.length === 0) {
        return 0;
      }
      const inserted = await tx
        .insert(alertDeliveries)
        .values(recipients.map((person) => ({id: newId(), workspaceId, alertId: alert.id, appId: alert.appId, personId: person.id, deadline: alert.deadline, offsetDays: alert.offsetDays, deliveryKey: deliveryKey(alert, person.id)})))
        .onConflictDoNothing()
        .returning({id: alertDeliveries.id});
      return inserted.length;
    });
  }
  return queued;
}

/** Claims marked `sending` that no run finished: they may have gone out, so they wait for a person. */
async function markInterrupted(db: AppDatabase, workspaceId: string, now: Date): Promise<number> {
  const stale = new Date(now.getTime() - DELIVERY_STALE_MINUTES * 60_000);
  const rows = await db
    .update(alertDeliveries)
    .set({status: DELIVERY_STATUS.interrupted, lastError: 'Interrupted while sending: it may or may not have gone out'})
    .where(and(eq(alertDeliveries.workspaceId, workspaceId), eq(alertDeliveries.status, DELIVERY_STATUS.sending), lte(alertDeliveries.claimedAt, stale)))
    .returning({id: alertDeliveries.id});
  return rows.length;
}

/** The run the daily job calls. Does nothing while sending is off. */
export async function sendDueNoticeAlerts(db: AppDatabase, workspaceId: string, options: SendOptions): Promise<SendResult> {
  const now = options.now ?? new Date();
  const settings = await getNotificationSettings(db, workspaceId);
  if (!settings.isSendingEnabled) {
    return {isSendingEnabled: false, queued: 0, sent: 0, failed: 0, interrupted: 0};
  }
  const from = options.from.trim();
  if (!from) {
    throw new ValidationError(`${ENV.emailFrom} is required to send notice alerts`);
  }
  const interrupted = await markInterrupted(db, workspaceId, now);
  const queued = await queueDueAlerts(db, workspaceId, settings, now);
  const ready = await db.select({id: alertDeliveries.id}).from(alertDeliveries).where(and(eq(alertDeliveries.workspaceId, workspaceId), retryableNow(now))).orderBy(asc(alertDeliveries.createdAt));
  let sent = 0;
  let failed = 0;
  for (const {id} of ready) {
    const outcome = await sendOne(db, workspaceId, id, from, options, now);
    sent += outcome === DELIVERY_STATUS.sent ? 1 : 0;
    failed += outcome === DELIVERY_STATUS.failed ? 1 : 0;
  }
  return {isSendingEnabled: true, queued, sent, failed, interrupted};
}

/** Claims one delivery (so no other run sends it), sends it, and records the outcome. */
async function sendOne(db: AppDatabase, workspaceId: string, id: string, from: string, options: SendOptions, now: Date): Promise<DeliveryStatus | null> {
  const [claimed] = await db
    .update(alertDeliveries)
    .set({status: DELIVERY_STATUS.sending, claimedAt: now, attempts: sql`${alertDeliveries.attempts} + 1`})
    .where(and(eq(alertDeliveries.id, id), retryableNow(now)))
    .returning();
  if (!claimed) {
    return null;
  }
  const [row] = await db
    .select({appId: apps.id, appName: apps.name, email: people.email})
    .from(apps)
    .innerJoin(people, eq(people.id, claimed.personId))
    .where(eq(apps.id, claimed.appId));
  try {
    await options.email.send(buildMessage({...row, deadline: claimed.deadline}, from, utcDate(now), options.appUrl));
    await db.update(alertDeliveries).set({status: DELIVERY_STATUS.sent, sentAt: now, lastError: null, nextAttemptAt: null}).where(eq(alertDeliveries.id, id));
    return DELIVERY_STATUS.sent;
  } catch (error: unknown) {
    // The error's name only: a message may quote the recipient's address.
    const name = (error instanceof Error ? error.name : 'Error').slice(0, DELIVERY_ERROR_MAX_LENGTH);
    const wait = DELIVERY_RETRY_BASE_MINUTES * 2 ** (claimed.attempts - 1);
    await db
      .update(alertDeliveries)
      .set({status: DELIVERY_STATUS.failed, lastError: name, nextAttemptAt: new Date(now.getTime() + wait * 60_000)})
      .where(eq(alertDeliveries.id, id));
    console.error('notice alert send failed', {deliveryId: id, name});
    return DELIVERY_STATUS.failed;
  }
}

/** Puts a failed or interrupted delivery back in the queue for the next run (a person decided to retry); one already queued stays as it is. */
export async function retryDelivery(db: AppDatabase, workspaceId: string, id: string): Promise<void> {
  const [row] = isUuid(id)
    ? await db.select({status: alertDeliveries.status}).from(alertDeliveries).where(and(eq(alertDeliveries.workspaceId, workspaceId), eq(alertDeliveries.id, id)))
    : [];
  if (!row || row.status === DELIVERY_STATUS.sent || row.status === DELIVERY_STATUS.sending) {
    throw new NotFoundError('No failed or interrupted delivery with this id');
  }
  await db
    .update(alertDeliveries)
    .set({status: DELIVERY_STATUS.pending, nextAttemptAt: null, attempts: 0})
    .where(and(eq(alertDeliveries.id, id), inArray(alertDeliveries.status, [DELIVERY_STATUS.failed, DELIVERY_STATUS.interrupted])));
}

/** The latest deliveries, newest first, for Settings › Notifications (names, never addresses). */
export async function listDeliveries(db: AppDatabase, workspaceId: string): Promise<DeliveryView[]> {
  return db
    .select({
      id: alertDeliveries.id,
      appId: alertDeliveries.appId,
      appName: apps.name,
      recipient: people.name,
      deadline: alertDeliveries.deadline,
      offsetDays: alertDeliveries.offsetDays,
      status: alertDeliveries.status,
      attempts: alertDeliveries.attempts,
      lastError: alertDeliveries.lastError,
      nextAttemptAt: alertDeliveries.nextAttemptAt,
      sentAt: alertDeliveries.sentAt,
      createdAt: alertDeliveries.createdAt,
    })
    .from(alertDeliveries)
    .innerJoin(apps, eq(apps.id, alertDeliveries.appId))
    .innerJoin(people, eq(people.id, alertDeliveries.personId))
    .where(eq(alertDeliveries.workspaceId, workspaceId))
    .orderBy(desc(alertDeliveries.createdAt))
    .limit(DELIVERY_LIST_LIMIT);
}

type MessageFacts = {appId: string; appName: string; email: string; deadline: string};

function buildMessage(facts: MessageFacts, from: string, today: string, appUrl: string | undefined) {
  const daysLeft = daysBetween(today, facts.deadline);
  const {subject, timing} = deadlineCopy(facts.appName, facts.deadline, daysLeft);
  const lines = [
    `${PRODUCT_NAME} reminder`,
    '',
    `The cancellation deadline for ${facts.appName} is ${facts.deadline}${timing}.`,
    'Give notice before the end of that day to avoid an automatic renewal, and record the decision on the Licences tab.',
  ];
  if (appUrl) {
    lines.push('', `Open the app: ${appUrl.replace(/\/$/, '')}${appRoute(facts.appId)}`);
  }
  return {from, to: [facts.email], subject, text: lines.join('\n')};
}

/** Subject and timing from calendar days left, not the scheduled checkpoint (a late run says how late). */
function deadlineCopy(appName: string, deadline: string, daysLeft: number) {
  if (daysLeft > 0) {
    return {subject: `Cancellation deadline in ${daysLeft} days: ${appName}`, timing: ` (${daysLeft} days away)`};
  }
  if (daysLeft === 0) {
    return {subject: `Cancellation deadline today: ${appName}`, timing: ' (today)'};
  }
  return {subject: `Cancellation deadline was ${deadline}: ${appName}`, timing: ` (${Math.abs(daysLeft)} days ago)`};
}
