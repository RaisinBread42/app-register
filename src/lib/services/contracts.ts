import {and, desc, eq, inArray} from 'drizzle-orm';
import {
  AUDIT_ACTION,
  CONTRACT_DECISIONS,
  CONTRACT_DECISION_NOTE_MAX_LENGTH,
  CONTRACT_NOTICE_PERIOD_MAX_DAYS,
  DEFAULT_CONTRACT_TIME_ZONE,
  type ContractDecision,
} from '@/lib/constants';
import {cancellationDeadline, isDeadlinePassed, isTimeZone} from '@/lib/contract-dates';
import type {AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import {appContracts, apps, contractDecisions} from '@/lib/db/schema';
import {todayIso} from '@/lib/notice-alerts';
import type {Actor} from './actor';
import {lockActiveApp} from './app-scope';
import {ValidationError} from './errors';
import {removeScheduledAlerts, scheduleAlerts} from './notice-alerts';
import {recordAppEvent} from './notice-actions';
import {atMost, optionalDate, requiredText} from './validation';

/**
 * [34] An app's contract (Journey D): renewal date, auto-renew, notice period and time
 * zone, kept as versions so the history stays. The cancellation deadline is worked out
 * from them (contract-dates.ts) unless a person set it by hand. A deadline that has
 * passed stays overdue until someone records a decision for it. `apps.renewal_date` and
 * `apps.notice_deadline` follow the newest version, so alerts, the Overview and the lists
 * keep working from them.
 */

export type ContractFields = {
  renewalDate: string | null;
  isAutoRenew: boolean;
  noticePeriodDays: number | null;
  timeZone: string;
  deadlineOverride: string | null;
};

export type ContractInput = {[K in keyof ContractFields]?: unknown};

export type DecisionView = {id: string; deadline: string; decision: ContractDecision; note: string; decidedBy: string; decidedAt: Date};

/** The contract now, as every app view carries it. */
export type ContractSummary = Omit<ContractFields, 'deadlineOverride'> & {
  cancellationDeadline: string | null;
  /** The deadline was set by hand, not worked out from the renewal date and notice period. */
  isDeadlineManual: boolean;
  /** The deadline has passed in the contract's time zone and nobody has recorded a decision for it. */
  isOverdue: boolean;
  /** The decision recorded for the current deadline, if any. */
  decision: DecisionView | null;
};

export type ContractVersionView = ContractFields & {id: string; cancellationDeadline: string | null; createdBy: string; createdAt: Date};

const NO_CONTRACT: ContractFields = {renewalDate: null, isAutoRenew: false, noticePeriodDays: null, timeZone: DEFAULT_CONTRACT_TIME_ZONE, deadlineOverride: null};

type ContractRow = typeof appContracts.$inferSelect;
type DecisionRow = typeof contractDecisions.$inferSelect;

const fieldsOf = (row: ContractRow): ContractFields => ({
  renewalDate: row.renewalDate,
  isAutoRenew: row.isAutoRenew,
  noticePeriodDays: row.noticePeriodDays,
  timeZone: row.timeZone,
  deadlineOverride: row.deadlineOverride,
});
const decisionOf = (row: DecisionRow): DecisionView => ({id: row.id, deadline: row.deadline, decision: row.decision, note: row.note, decidedBy: row.decidedBy, decidedAt: row.decidedAt});

/** The summary of a contract version, given the decisions recorded on its app. */
export function summarize(fields: ContractFields, decisions: DecisionView[], now: Date): ContractSummary {
  const deadline = cancellationDeadline(fields);
  const decision = deadline ? (decisions.find((row) => row.deadline === deadline) ?? null) : null;
  const {deadlineOverride, ...rest} = fields;
  return {
    ...rest,
    cancellationDeadline: deadline,
    isDeadlineManual: deadlineOverride !== null,
    isOverdue: deadline !== null && decision === null && isDeadlinePassed(deadline, fields.timeZone, now),
    decision,
  };
}

/** The newest contract version and every decision of several apps, two queries in all. */
export async function contractSummaries(db: AppDatabase, workspaceId: string, appIds: string[], now = new Date()): Promise<Map<string, ContractSummary>> {
  if (appIds.length === 0) {
    return new Map();
  }
  const versions = await db
    .selectDistinctOn([appContracts.appId])
    .from(appContracts)
    .where(and(eq(appContracts.workspaceId, workspaceId), inArray(appContracts.appId, appIds)))
    .orderBy(appContracts.appId, desc(appContracts.createdAt), desc(appContracts.id));
  const decisions = await db
    .select()
    .from(contractDecisions)
    .where(and(eq(contractDecisions.workspaceId, workspaceId), inArray(contractDecisions.appId, appIds)))
    .orderBy(desc(contractDecisions.decidedAt));
  return new Map(
    versions.map((version) => [version.appId, summarize(fieldsOf(version), decisions.filter((row) => row.appId === version.appId).map(decisionOf), now)]),
  );
}

/** Every version of an app's contract and every decision, newest first (the Licences tab). */
export async function contractHistory(db: AppDatabase, workspaceId: string, appId: string): Promise<{versions: ContractVersionView[]; decisions: DecisionView[]}> {
  const versions = await db
    .select()
    .from(appContracts)
    .where(and(eq(appContracts.workspaceId, workspaceId), eq(appContracts.appId, appId)))
    .orderBy(desc(appContracts.createdAt), desc(appContracts.id));
  const decisions = await db
    .select()
    .from(contractDecisions)
    .where(and(eq(contractDecisions.workspaceId, workspaceId), eq(contractDecisions.appId, appId)))
    .orderBy(desc(contractDecisions.decidedAt));
  return {
    versions: versions.map((row) => ({...fieldsOf(row), id: row.id, cancellationDeadline: cancellationDeadline(fieldsOf(row)), createdBy: row.createdBy, createdAt: row.createdAt})),
    decisions: decisions.map(decisionOf),
  };
}

async function currentContract(tx: AppDatabase, workspaceId: string, appId: string): Promise<ContractRow | undefined> {
  const [row] = await tx
    .select()
    .from(appContracts)
    .where(and(eq(appContracts.workspaceId, workspaceId), eq(appContracts.appId, appId)))
    .orderBy(desc(appContracts.createdAt), desc(appContracts.id))
    .limit(1);
  return row;
}

/** Checks a contract sent by a client. Left-out fields take their defaults: no dates, no auto-renew, UTC. */
export function validateContract(input: ContractInput): ContractFields {
  const renewalDate = optionalDate(input.renewalDate, 'renewal date');
  const deadlineOverride = optionalDate(input.deadlineOverride, 'cancellation deadline set by hand');
  const period = input.noticePeriodDays ?? null;
  if (period !== null && !(Number.isInteger(period) && (period as number) >= 0 && (period as number) <= CONTRACT_NOTICE_PERIOD_MAX_DAYS)) {
    throw new ValidationError(`Notice period: a whole number of days from 0 to ${CONTRACT_NOTICE_PERIOD_MAX_DAYS}`);
  }
  if (input.isAutoRenew !== undefined && typeof input.isAutoRenew !== 'boolean') {
    throw new ValidationError('Auto-renew: true or false');
  }
  const timeZone = input.timeZone ?? DEFAULT_CONTRACT_TIME_ZONE;
  if (typeof timeZone !== 'string' || !isTimeZone(timeZone)) {
    throw new ValidationError('Time zone: choose a time zone such as Europe/London, or UTC');
  }
  if (renewalDate && deadlineOverride && deadlineOverride > renewalDate) {
    throw new ValidationError('Cancellation deadline: it must be on or before the renewal date');
  }
  return {renewalDate, isAutoRenew: input.isAutoRenew === true, noticePeriodDays: period as number | null, timeZone, deadlineOverride};
}

/**
 * Writes a new contract version and makes the app's own dates follow it: the renewal
 * date, and the cancellation deadline as the notice deadline, with its alerts. Runs
 * inside the caller's transaction, with the app's row locked.
 */
async function writeVersion(tx: AppDatabase, workspaceId: string, appId: string, fields: ContractFields, actor: Actor, today: string): Promise<void> {
  const [before] = await tx.select({noticeDeadline: apps.noticeDeadline}).from(apps).where(eq(apps.id, appId));
  const deadline = cancellationDeadline(fields);
  await tx.insert(appContracts).values({id: newId(), workspaceId, appId, ...fields, createdBy: actor.name});
  await tx.update(apps).set({renewalDate: fields.renewalDate, noticeDeadline: deadline}).where(eq(apps.id, appId));
  if (before?.noticeDeadline !== deadline) {
    await removeScheduledAlerts(tx, workspaceId, appId);
    if (deadline) {
      await scheduleAlerts(tx, workspaceId, appId, deadline, today);
    }
  }
}

/** Saves a new version of an active app's contract (the Licences tab, or the API). */
export async function saveContract(db: AppDatabase, workspaceId: string, appId: string, input: ContractInput, actor: Actor, today = todayIso()): Promise<void> {
  const fields = validateContract(input);
  await db.transaction(async (tx) => {
    await lockActiveApp(tx, workspaceId, appId);
    await writeVersion(tx, workspaceId, appId, fields, actor, today);
  });
}

/**
 * Keeps the contract in step when the app's own renewal date or notice deadline is
 * edited (the app form, or `PATCH /api/apps/:id`): a new renewal date goes into a new
 * version; a new notice deadline becomes a deadline set by hand. Returns the deadline
 * the app should now hold. Called inside the app write's transaction.
 */
export async function followAppDates(
  tx: AppDatabase,
  workspaceId: string,
  appId: string,
  before: {renewalDate: string | null; noticeDeadline: string | null},
  after: {renewalDate: string | null; noticeDeadline: string | null},
  actor: Actor,
): Promise<string | null> {
  const isRenewalChanged = after.renewalDate !== before.renewalDate;
  const isDeadlineChanged = after.noticeDeadline !== before.noticeDeadline;
  if (!isRenewalChanged && !isDeadlineChanged) {
    return after.noticeDeadline;
  }
  const current = await currentContract(tx, workspaceId, appId);
  const fields: ContractFields = {
    ...(current ? fieldsOf(current) : NO_CONTRACT),
    renewalDate: after.renewalDate,
    ...(isDeadlineChanged ? {deadlineOverride: after.noticeDeadline} : {}),
  };
  if (fields.renewalDate && fields.deadlineOverride && fields.deadlineOverride > fields.renewalDate) {
    fields.deadlineOverride = null;
  }
  await tx.insert(appContracts).values({id: newId(), workspaceId, appId, ...fields, createdBy: actor.name});
  return cancellationDeadline(fields);
}

/** Records what happens at the current cancellation deadline, with a note, and writes an audit event. */
export async function recordDecision(
  db: AppDatabase,
  workspaceId: string,
  appId: string,
  input: {decision?: unknown; note?: unknown},
  actor: Actor,
  now = new Date(),
): Promise<void> {
  const decision = CONTRACT_DECISIONS.find((candidate) => candidate === input.decision);
  if (!decision) {
    throw new ValidationError(`Decision: choose ${CONTRACT_DECISIONS.join(', ')}`);
  }
  const note = atMost(requiredText(input.note, 'note'), CONTRACT_DECISION_NOTE_MAX_LENGTH, 'note');
  await db.transaction(async (tx) => {
    await lockActiveApp(tx, workspaceId, appId);
    const current = await currentContract(tx, workspaceId, appId);
    const deadline = current ? cancellationDeadline(fieldsOf(current)) : null;
    if (!current || !deadline) {
      throw new ValidationError('Decision: this application has no cancellation deadline to decide on. Add the contract first.');
    }
    await tx.insert(contractDecisions).values({id: newId(), workspaceId, appId, contractId: current.id, deadline, decision, note, decidedBy: actor.name, decidedAt: now});
    await recordAppEvent(tx, workspaceId, appId, {action: AUDIT_ACTION.contractDecided, actor, fromValue: deadline, toValue: decision, note}, now);
  });
}
