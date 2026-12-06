import {and, asc, desc, eq, inArray, lt, lte, ne, or, sql} from 'drizzle-orm';
import {
  ALERT_RECIPIENTS_MAX,
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  DEFAULT_CONTRACT_TIME_ZONE,
  DELIVERY_ERROR_MAX_LENGTH,
  DELIVERY_LIST_LIMIT,
  DELIVERY_MAX_ATTEMPTS,
  DELIVERY_RETRY_BASE_MINUTES,
  DELIVERY_STALE_MINUTES,
  DELIVERY_STATUS,
  EMAIL_PROVIDER,
  ENV,
  NOTICE_ALERT_STATUS,
  PERSON_STATUS,
  PRODUCT_NAME,
  appRoute,
  type DeliveryStatus,
  type EmailProvider,
} from '@/lib/constants';
import {daysBetween, todayIn} from '@/lib/contract-dates';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {alertDeliveries, alertRecipients, apps, auditEvents, noticeAlerts, people, workspaces} from '@/lib/db/schema';
import type {EmailPort} from '@/lib/email';
import {addDaysIso} from '@/lib/notice-alerts';
import {SYSTEM_ACTOR, actorColumns, type Actor} from './actor';
import {activeAppsIn} from './app-scope';
import {contractSummaries, type ContractSummary} from './contracts';
import {errorCode, NotFoundError, ValidationError} from './errors';
import {hasDemoData} from './workspaces';
import {recordAppEvent} from './notice-actions';
import {reminderWords} from './notice-alerts';

/**
 * [35] Deadline alerts (Journey D): 90, 60 and 30 days before each cancellation deadline.
 *
 * A run (the daily job) does three things, only while sending is on:
 * 1. A `sending` claim older than DELIVERY_STALE_MINUTES is a run that stopped mid-send:
 *    it becomes `interrupted` and is never resent on its own (it may have gone out).
 * 2. Due checkpoints, *in each contract's time zone*, get one delivery per recipient. Per
 *    deadline only the latest due checkpoint is sent; earlier ones still waiting (sending was
 *    off) are recorded as skipped, so switching sending on never floods anyone. A deadline
 *    already passed sends nothing. A checkpoint with nobody to send to stays waiting.
 *    The delivery key (app, deadline, checkpoint, person) is unique, so nothing is queued twice.
 * 3. Each pending delivery, and each failed one whose wait is over, is claimed and checked
 *    again just before sending: the app is active, the deadline is still the current one with
 *    no decision, no later reminder for it is due, and the person is still an active recipient.
 *    If not, it is skipped with the reason. A send failure stores the error's name (never an
 *    address) and waits 1, 2, 4, 8 hours; once the provider has accepted an email it is never
 *    sent again, even if recording that fails (it is then interrupted, for a person to check).
 * A dry run lists what the next run would send, sending nothing. Sending can only be turned on
 * after a dry run that showed the current recipients.
 */

export type SendOptions = {email: EmailPort; from: string; appUrl?: string; now?: Date; provider?: EmailProvider};
export type SendResult = {isSendingEnabled: boolean; queued: number; sent: number; failed: number; interrupted: number; skipped: number};

export type NotificationSettings = {
  toOwner: boolean;
  toBackup: boolean;
  /** Active people who get every alert besides each app's owner and backup. */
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
  provider: EmailProvider | null;
  createdAt: Date;
};

/** Why a delivery was skipped, as Settings shows it. */
const SKIPPED = {
  appArchived: 'Not sent: the application was archived',
  deadlineChanged: 'Not sent: the deadline changed',
  decided: 'Not sent: a decision was recorded for this deadline',
  passed: 'Not sent: the deadline passed before it could be sent',
  superseded: 'Not sent: a later reminder for the same deadline was due',
  personLeft: 'Not sent: the person has left',
  notRecipient: 'Not sent: no longer a recipient',
} as const;
const INTERRUPTED = 'Interrupted while sending: it may or may not have gone out';
const MINUTE_MS = 60_000;

/** The settings; extra recipients who have since left are left out (they get nothing and need not be removed by hand). */
export async function getNotificationSettings(db: AppDatabase, workspaceId: string): Promise<NotificationSettings> {
  const [row] = await db
    .select({toOwner: workspaces.alertsToOwner, toBackup: workspaces.alertsToBackup, isSendingEnabled: workspaces.alertsSendingEnabled, dryRunAt: workspaces.alertsDryRunAt})
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId));
  const extra = await db
    .select({personId: alertRecipients.personId})
    .from(alertRecipients)
    .innerJoin(people, and(eq(people.id, alertRecipients.personId), eq(people.workspaceId, alertRecipients.workspaceId)))
    .where(and(eq(alertRecipients.workspaceId, workspaceId), eq(people.status, PERSON_STATUS.active)))
    .orderBy(asc(alertRecipients.personId));
  return {...row, extraRecipientIds: extra.map((entry) => entry.personId)};
}

const sameRecipients = (a: NotificationSettings, b: NotificationSettings) =>
  a.toOwner === b.toOwner && a.toBackup === b.toBackup && [...a.extraRecipientIds].sort().join() === [...b.extraRecipientIds].sort().join();

/** Locks the workspace's notification settings until the transaction ends, so changes and dry runs take turns. */
async function lockSettings(tx: AppDatabase, workspaceId: string): Promise<void> {
  await tx.select({id: workspaces.id}).from(workspaces).where(eq(workspaces.id, workspaceId)).for('update');
}

/**
 * Changes who gets alerts and whether they are sent, with an audit event. Changing the
 * recipients clears the dry run and turns sending off; turning sending on in the same request
 * is refused, since no dry run has shown the new list.
 */
export async function updateNotificationSettings(
  db: AppDatabase,
  workspaceId: string,
  input: {toOwner?: unknown; toBackup?: unknown; extraRecipientIds?: unknown; isSendingEnabled?: unknown},
  actor: Actor = SYSTEM_ACTOR,
): Promise<NotificationSettings> {
  for (const key of ['toOwner', 'toBackup', 'isSendingEnabled'] as const) {
    if (input[key] !== undefined && typeof input[key] !== 'boolean') {
      throw new ValidationError(`${key}: true or false`);
    }
  }
  const extra = validRecipientIds(input.extraRecipientIds);
  return db.transaction(async (tx) => {
    await lockSettings(tx, workspaceId);
    const current = await getNotificationSettings(tx, workspaceId);
    const next = {
      toOwner: (input.toOwner as boolean | undefined) ?? current.toOwner,
      toBackup: (input.toBackup as boolean | undefined) ?? current.toBackup,
      extraRecipientIds: extra ?? current.extraRecipientIds,
    };
    const isRecipientsChanged = !sameRecipients(current, {...current, ...next});
    const dryRunAt = isRecipientsChanged ? null : current.dryRunAt;
    const isSendingEnabled = (input.isSendingEnabled as boolean | undefined) ?? (isRecipientsChanged ? false : current.isSendingEnabled);
    if (isSendingEnabled && dryRunAt === null) {
      throw new ValidationError('Sending: run the dry run first, to see what would be sent to whom');
    }
    if (extra !== undefined) {
      await assertActivePeople(tx, workspaceId, extra);
      await tx.delete(alertRecipients).where(eq(alertRecipients.workspaceId, workspaceId));
      if (extra.length) {
        await tx.insert(alertRecipients).values(extra.map((personId) => ({workspaceId, personId})));
      }
    }
    await tx
      .update(workspaces)
      .set({alertsToOwner: next.toOwner, alertsToBackup: next.toBackup, alertsSendingEnabled: isSendingEnabled, alertsDryRunAt: dryRunAt})
      .where(eq(workspaces.id, workspaceId));
    const after = await getNotificationSettings(tx, workspaceId);
    if (isRecipientsChanged || after.isSendingEnabled !== current.isSendingEnabled) {
      await recordSettingsEvent(tx, workspaceId, current, after, actor);
    }
    return after;
  });
}

function validRecipientIds(value: unknown): string[] | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (!Array.isArray(value) || value.length > ALERT_RECIPIENTS_MAX || !value.every((id) => typeof id === 'string' && isUuid(id))) {
    throw new ValidationError(`extraRecipientIds: a list of at most ${ALERT_RECIPIENTS_MAX} person ids`);
  }
  return [...new Set(value as string[])];
}

async function assertActivePeople(tx: AppDatabase, workspaceId: string, ids: string[]): Promise<void> {
  const active = ids.length
    ? await tx.select({id: people.id}).from(people).where(and(eq(people.workspaceId, workspaceId), inArray(people.id, ids), eq(people.status, PERSON_STATUS.active)))
    : [];
  if (active.length !== ids.length) {
    throw new ValidationError('extraRecipientIds: every recipient must be an active person in this workspace');
  }
}

/** "Recipients: owner, backup owner and 2 more people; sending off". Counts only: no names or addresses. */
function settingsWords(settings: NotificationSettings): string {
  const who = [...(settings.toOwner ? ['owner'] : []), ...(settings.toBackup ? ['backup owner'] : [])];
  const more = settings.extraRecipientIds.length;
  const people = more ? [...who, `${more} more ${more === 1 ? 'person' : 'people'}`] : who;
  const list = people.length ? people.join(people.length > 2 ? ', ' : ' and ') : 'nobody';
  return `Recipients: ${list}; sending ${settings.isSendingEnabled ? 'on' : 'off'}`;
}

async function recordSettingsEvent(tx: AppDatabase, workspaceId: string, before: NotificationSettings, after: NotificationSettings, actor: Actor): Promise<void> {
  await tx.insert(auditEvents).values({
    id: newId(),
    workspaceId,
    occurredAt: new Date(),
    ...actorColumns(actor),
    action: AUDIT_ACTION.notificationsChanged,
    subjectKind: AUDIT_SUBJECT.workspace,
    subjectId: workspaceId,
    fromValue: before.isSendingEnabled ? 'on' : 'off',
    toValue: after.isSendingEnabled ? 'on' : 'off',
    note: settingsWords(after),
  });
}

type DueAlert = {id: string; appId: string; appName: string; deadline: string; offsetDays: number; dueOn: string; ownerId: string; backupId: string | null};

/** One deadline's due checkpoints: the latest one to send, the earlier ones it supersedes, and whether the deadline has passed. */
type DueDeadline = {latest: DueAlert; superseded: DueAlert[]; isPassed: boolean};

/** Scheduled alerts on active apps whose day has come in their contract's time zone, grouped by deadline. */
async function dueDeadlines(db: AppDatabase, workspaceId: string, now: Date): Promise<DueDeadline[]> {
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
    .where(
      and(
        eq(noticeAlerts.workspaceId, workspaceId),
        eq(noticeAlerts.status, NOTICE_ALERT_STATUS.scheduled),
        lte(noticeAlerts.dueOn, addDaysIso(now.toISOString().slice(0, 10), 1)),
        activeAppsIn(workspaceId),
      ),
    )
    .orderBy(asc(apps.name), asc(noticeAlerts.noticeDeadline), asc(noticeAlerts.offsetDays));
  const contracts = await contractSummaries(db, workspaceId, [...new Set(rows.map((row) => row.appId))], now);
  const today = (appId: string) => todayIn(contracts.get(appId)?.timeZone ?? DEFAULT_CONTRACT_TIME_ZONE, now);
  const groups = new Map<string, DueAlert[]>();
  for (const row of rows.filter((alert) => alert.dueOn <= today(alert.appId))) {
    const key = `${row.appId}:${row.deadline}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  // Ordered by offset, smallest first: the first is the latest checkpoint.
  return [...groups.values()].map(([latest, ...superseded]) => ({latest, superseded, isPassed: latest.deadline < today(latest.appId)}));
}

/** Who an alert goes to: the owner and backup (as the settings say) and the extra recipients, active people only, each once. */
async function recipientsOf(db: AppDatabase, workspaceId: string, alert: Pick<DueAlert, 'ownerId' | 'backupId'>, settings: NotificationSettings): Promise<{id: string; name: string}[]> {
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

const deliveryKey = (alert: Pick<DueAlert, 'appId' | 'deadline' | 'offsetDays'>, personId: string) => `${alert.appId}:${alert.deadline}:${alert.offsetDays}:${personId}`;

/**
 * What the next run would send, sending nothing. It counts as the dry run only when the
 * recipients did not change while it ran; a change in between leaves sending needing another.
 */
export async function dryRunNoticeAlerts(db: AppDatabase, workspaceId: string, now = new Date(), actor: Actor = SYSTEM_ACTOR): Promise<PlannedEmail[]> {
  const settings = await getNotificationSettings(db, workspaceId);
  const plan: PlannedEmail[] = [];
  for (const {latest, isPassed} of await dueDeadlines(db, workspaceId, now)) {
    if (!isPassed) {
      const recipients = await recipientsOf(db, workspaceId, latest, settings);
      plan.push({appId: latest.appId, appName: latest.appName, deadline: latest.deadline, offsetDays: latest.offsetDays, dueOn: latest.dueOn, recipients: recipients.map((person) => person.name)});
    }
  }
  const waiting = await db
    .select({appId: alertDeliveries.appId, appName: apps.name, deadline: alertDeliveries.deadline, offsetDays: alertDeliveries.offsetDays, recipient: people.name})
    .from(alertDeliveries)
    .innerJoin(apps, eq(apps.id, alertDeliveries.appId))
    .innerJoin(people, eq(people.id, alertDeliveries.personId))
    .where(and(eq(alertDeliveries.workspaceId, workspaceId), retryableNow(now)));
  for (const row of waiting) {
    plan.push({appId: row.appId, appName: row.appName, deadline: row.deadline, offsetDays: row.offsetDays, dueOn: addDaysIso(row.deadline, -row.offsetDays), recipients: [row.recipient]});
  }
  await db.transaction(async (tx) => {
    await lockSettings(tx, workspaceId);
    if (sameRecipients(settings, await getNotificationSettings(tx, workspaceId))) {
      await tx.update(workspaces).set({alertsDryRunAt: now}).where(eq(workspaces.id, workspaceId));
      await tx.insert(auditEvents).values({
        id: newId(),
        workspaceId,
        occurredAt: now,
        ...actorColumns(actor),
        action: AUDIT_ACTION.alertsDryRun,
        subjectKind: AUDIT_SUBJECT.workspace,
        subjectId: workspaceId,
        note: `${plan.length} ${plan.length === 1 ? 'reminder' : 'reminders'} would be sent`,
      });
    }
  });
  return plan;
}

/** Pending deliveries, and failed ones whose wait is over with tries left. */
function retryableNow(now: Date) {
  return or(
    eq(alertDeliveries.status, DELIVERY_STATUS.pending),
    and(eq(alertDeliveries.status, DELIVERY_STATUS.failed), lte(alertDeliveries.nextAttemptAt, now), lt(alertDeliveries.attempts, DELIVERY_MAX_ATTEMPTS)),
  );
}

/**
 * Queues each due deadline's deliveries and marks its checkpoints done, in one transaction per
 * deadline: the latest checkpoint is queued, earlier ones are recorded as skipped (superseded),
 * and all are skipped when the deadline has passed. A deadline with nobody to send to stays waiting.
 */
async function queueDueAlerts(db: AppDatabase, workspaceId: string, settings: NotificationSettings, now: Date): Promise<number> {
  let queued = 0;
  for (const {latest, superseded, isPassed} of await dueDeadlines(db, workspaceId, now)) {
    const recipients = await recipientsOf(db, workspaceId, latest, settings);
    if (recipients.length === 0) {
      continue;
    }
    queued += await db.transaction(async (tx) => {
      const claimed = await tx
        .update(noticeAlerts)
        .set({status: NOTICE_ALERT_STATUS.sent, sentAt: now})
        .where(and(inArray(noticeAlerts.id, [latest, ...superseded].map((alert) => alert.id)), eq(noticeAlerts.status, NOTICE_ALERT_STATUS.scheduled)))
        .returning({id: noticeAlerts.id});
      const alerts = [latest, ...superseded].filter((alert) => claimed.some((row) => row.id === alert.id));
      const rows = alerts.flatMap((alert) => {
        const reason = isPassed ? SKIPPED.passed : alert === latest ? null : SKIPPED.superseded;
        return recipients.map((person) => ({
          id: newId(),
          workspaceId,
          alertId: alert.id,
          appId: alert.appId,
          personId: person.id,
          deadline: alert.deadline,
          offsetDays: alert.offsetDays,
          deliveryKey: deliveryKey(alert, person.id),
          ...(reason ? {status: DELIVERY_STATUS.skipped, lastError: reason} : {}),
        }));
      });
      if (rows.length === 0) {
        return 0;
      }
      const inserted = await tx.insert(alertDeliveries).values(rows).onConflictDoNothing().returning({status: alertDeliveries.status});
      return inserted.filter((row) => row.status === DELIVERY_STATUS.pending).length;
    });
  }
  return queued;
}

/** A `sending` claim made before this is a run that stopped mid-send. [102] reuses it. */
export function staleClaimBefore(now: Date): Date {
  return new Date(now.getTime() - DELIVERY_STALE_MINUTES * MINUTE_MS);
}

/** Claims marked `sending` that no run finished: they may have gone out, so they wait for a person. */
async function markInterrupted(db: AppDatabase, workspaceId: string, now: Date): Promise<number> {
  const stale = staleClaimBefore(now);
  const rows = await db
    .update(alertDeliveries)
    .set({status: DELIVERY_STATUS.interrupted, lastError: INTERRUPTED})
    .where(and(eq(alertDeliveries.workspaceId, workspaceId), eq(alertDeliveries.status, DELIVERY_STATUS.sending), lte(alertDeliveries.claimedAt, stale)))
    .returning({id: alertDeliveries.id});
  return rows.length;
}

/** The run the daily job calls. Does nothing while sending is off, or while the workspace holds demo data ([38]: a reminder about a fictional application never reaches an inbox). */
export async function sendDueNoticeAlerts(db: AppDatabase, workspaceId: string, options: SendOptions): Promise<SendResult> {
  const now = options.now ?? new Date();
  const settings = await getNotificationSettings(db, workspaceId);
  if (!settings.isSendingEnabled || (await hasDemoData(db, workspaceId))) {
    return {isSendingEnabled: false, queued: 0, sent: 0, failed: 0, interrupted: 0, skipped: 0};
  }
  const from = options.from.trim();
  if (!from) {
    throw new ValidationError(`${ENV.emailFrom} is required to send notice alerts`);
  }
  const interrupted = await markInterrupted(db, workspaceId, now);
  const queued = await queueDueAlerts(db, workspaceId, settings, now);
  const ready = await db.select({id: alertDeliveries.id}).from(alertDeliveries).where(and(eq(alertDeliveries.workspaceId, workspaceId), retryableNow(now))).orderBy(asc(alertDeliveries.createdAt));
  const result = {isSendingEnabled: true, queued, sent: 0, failed: 0, interrupted, skipped: 0};
  // A claim's time moves on with the run, so one made minutes into a long run never looks stale to another run.
  const startedAt = Date.now();
  const clock = () => new Date(now.getTime() + Date.now() - startedAt);
  for (const {id} of ready) {
    const outcome = await sendOne(db, workspaceId, id, from, options, now, clock());
    result.sent += outcome === DELIVERY_STATUS.sent ? 1 : 0;
    result.failed += outcome === DELIVERY_STATUS.failed ? 1 : 0;
    result.skipped += outcome === DELIVERY_STATUS.skipped ? 1 : 0;
  }
  return result;
}

/** The error's name only, cut to fit: a message may quote the recipient's address. */
export function deliveryErrorName(error: unknown): string {
  return (error instanceof Error ? error.name : 'Error').slice(0, DELIVERY_ERROR_MAX_LENGTH);
}

/** When a failed send is tried again: 1, 2, 4, 8 hours after its 1st, 2nd, 3rd, 4th attempt; never after the last. [102] reuses it. */
export function nextAttemptAfter(attempts: number, now: Date): Date | null {
  return attempts < DELIVERY_MAX_ATTEMPTS ? new Date(now.getTime() + DELIVERY_RETRY_BASE_MINUTES * 2 ** (attempts - 1) * MINUTE_MS) : null;
}

type Claimed = typeof alertDeliveries.$inferSelect;

/** Why a claimed delivery must not go out now, or null when it should. */
async function reasonNotToSend(db: AppDatabase, workspaceId: string, claimed: Claimed, contract: ContractSummary | null, now: Date): Promise<string | null> {
  const [app] = await db
    .select({archivedAt: apps.archivedAt, ownerId: apps.ownerId, backupId: apps.backupOwnerId, noticeDeadline: apps.noticeDeadline})
    .from(apps)
    .where(eq(apps.id, claimed.appId));
  if (!app || app.archivedAt) {
    return SKIPPED.appArchived;
  }
  if ((contract ? contract.cancellationDeadline : app.noticeDeadline) !== claimed.deadline) {
    return SKIPPED.deadlineChanged;
  }
  if (contract?.decision) {
    return SKIPPED.decided;
  }
  if (claimed.deadline < todayIn(contract?.timeZone ?? DEFAULT_CONTRACT_TIME_ZONE, now)) {
    return SKIPPED.passed;
  }
  const [later] = await db
    .select({id: alertDeliveries.id})
    .from(alertDeliveries)
    .where(
      and(
        eq(alertDeliveries.workspaceId, workspaceId),
        eq(alertDeliveries.appId, claimed.appId),
        eq(alertDeliveries.personId, claimed.personId),
        eq(alertDeliveries.deadline, claimed.deadline),
        lt(alertDeliveries.offsetDays, claimed.offsetDays),
        ne(alertDeliveries.status, DELIVERY_STATUS.skipped),
      ),
    )
    .limit(1);
  if (later) {
    return SKIPPED.superseded;
  }
  const [person] = await db.select({status: people.status}).from(people).where(eq(people.id, claimed.personId));
  if (person?.status !== PERSON_STATUS.active) {
    return SKIPPED.personLeft;
  }
  const recipients = await recipientsOf(db, workspaceId, {ownerId: app.ownerId, backupId: app.backupId}, await getNotificationSettings(db, workspaceId));
  return recipients.some((recipient) => recipient.id === claimed.personId) ? null : SKIPPED.notRecipient;
}

/** Only the run that holds the claim may finish it: a row another run marked interrupted meanwhile stays so. */
const stillMine = (id: string, claimedAt: Date) => and(eq(alertDeliveries.id, id), eq(alertDeliveries.status, DELIVERY_STATUS.sending), eq(alertDeliveries.claimedAt, claimedAt));

/** Claims one delivery (so no other run sends it), checks it is still right to send, sends it, and records the outcome. */
async function sendOne(db: AppDatabase, workspaceId: string, id: string, from: string, options: SendOptions, now: Date, claimedAt: Date): Promise<DeliveryStatus | null> {
  const [claimed] = await db
    .update(alertDeliveries)
    .set({status: DELIVERY_STATUS.sending, claimedAt, attempts: sql`${alertDeliveries.attempts} + 1`})
    .where(and(eq(alertDeliveries.id, id), retryableNow(now)))
    .returning();
  if (!claimed) {
    return null;
  }
  const contract = (await contractSummaries(db, workspaceId, [claimed.appId], now)).get(claimed.appId) ?? null;
  const reason = await reasonNotToSend(db, workspaceId, claimed, contract, now);
  if (reason) {
    await db.update(alertDeliveries).set({status: DELIVERY_STATUS.skipped, lastError: reason, nextAttemptAt: null}).where(stillMine(id, claimedAt));
    return DELIVERY_STATUS.skipped;
  }
  const [row] = await db
    .select({appId: apps.id, appName: apps.name, email: people.email})
    .from(apps)
    .innerJoin(people, eq(people.id, claimed.personId))
    .where(eq(apps.id, claimed.appId));
  const today = todayIn(contract?.timeZone ?? DEFAULT_CONTRACT_TIME_ZONE, now);
  try {
    await options.email.send(buildMessage({...row, deadline: claimed.deadline}, from, today, options.appUrl));
  } catch (error: unknown) {
    const name = deliveryErrorName(error);
    await db
      .update(alertDeliveries)
      .set({status: DELIVERY_STATUS.failed, lastError: name, nextAttemptAt: nextAttemptAfter(claimed.attempts, now)})
      .where(stillMine(id, claimedAt));
    console.error('notice alert send failed', {deliveryId: id, name});
    return DELIVERY_STATUS.failed;
  }
  // The provider took it: it must never be sent again. If recording that fails, the claim stays and
  // later reads as interrupted, for a person to check, rather than failed and resent.
  try {
    await db
      .update(alertDeliveries)
      .set({status: DELIVERY_STATUS.sent, sentAt: now, lastError: null, nextAttemptAt: null, provider: options.provider ?? EMAIL_PROVIDER.sink})
      .where(stillMine(id, claimedAt));
  } catch (error: unknown) {
    console.error('notice alert sent but not recorded', {deliveryId: id, name: (error as Error | undefined)?.name, code: errorCode(error)});
  }
  return DELIVERY_STATUS.sent;
}

/** Puts a failed or interrupted delivery back in the queue for the next run (a person decided to retry); one already queued stays as it is. */
export async function retryDelivery(db: AppDatabase, workspaceId: string, id: string, actor: Actor = SYSTEM_ACTOR): Promise<void> {
  const retryable = [DELIVERY_STATUS.failed, DELIVERY_STATUS.interrupted];
  const [row] = isUuid(id)
    ? await db
        .select({status: alertDeliveries.status, appId: alertDeliveries.appId, deadline: alertDeliveries.deadline, offsetDays: alertDeliveries.offsetDays})
        .from(alertDeliveries)
        .where(and(eq(alertDeliveries.workspaceId, workspaceId), eq(alertDeliveries.id, id)))
    : [];
  if (!row || !(retryable as DeliveryStatus[]).includes(row.status)) {
    throw new NotFoundError('No failed or interrupted delivery with this id');
  }
  await db.transaction(async (tx) => {
    const retried = await tx
      .update(alertDeliveries)
      .set({status: DELIVERY_STATUS.pending, nextAttemptAt: null, attempts: 0, lastError: null})
      .where(and(eq(alertDeliveries.id, id), inArray(alertDeliveries.status, retryable)))
      .returning({id: alertDeliveries.id});
    if (retried.length > 0) {
      const event = {action: AUDIT_ACTION.alertRetried, actor, fromValue: row.status, toValue: DELIVERY_STATUS.pending, note: reminderWords(row.offsetDays, row.deadline)};
      await recordAppEvent(tx, workspaceId, row.appId, event);
    }
  });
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
      provider: alertDeliveries.provider,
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

/** `today` is the date in the contract's time zone, so "in 30 days" means 30 days where the contract is. */
function buildMessage(facts: MessageFacts, from: string, today: string, appUrl: string | undefined) {
  const daysLeft = daysBetween(today, facts.deadline);
  const {subject, timing} = deadlineCopy(facts.appName, daysLeft);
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

const days = (count: number) => `${count} ${count === 1 ? 'day' : 'days'}`;

/** Subject and timing from calendar days left, not the scheduled checkpoint (a late run says how late). A passed deadline is never sent. */
function deadlineCopy(appName: string, daysLeft: number) {
  if (daysLeft === 0) {
    return {subject: `Cancellation deadline today: ${appName}`, timing: ' (today)'};
  }
  return {subject: `Cancellation deadline in ${days(daysLeft)}: ${appName}`, timing: ` (${days(daysLeft)} away)`};
}
