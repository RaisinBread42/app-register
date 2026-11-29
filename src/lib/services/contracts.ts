import {and, desc, eq, inArray} from 'drizzle-orm';
import {
  AUDIT_ACTION,
  CONTRACT_DECISIONS,
  CONTRACT_DECISION_NOTE_MAX_LENGTH,
  CONTRACT_NOTICE_PERIOD_MAX_DAYS,
  DEADLINE_NOTICE_DAYS,
  DEADLINE_NOTICE_SOON_DAYS,
  DEFAULT_CONTRACT_TIME_ZONE,
  NOTICE_SEVERITY,
  type ContractDecision,
  type EnteredNoticeSeverity,
} from '@/lib/constants';
import {canonicalTimeZone, cancellationDeadline, daysBetween, isDeadlinePassed, todayIn} from '@/lib/contract-dates';
import type {AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import {appContracts, apps, contractDecisions} from '@/lib/db/schema';
import {addDaysIso, todayIso} from '@/lib/notice-alerts';
import type {Actor} from './actor';
import type {DeadlineFacts} from './entered-health';
import {lockActiveApp} from './app-scope';
import {ValidationError} from './errors';
import {removeScheduledAlerts, scheduleAlerts} from './notice-alerts';
import {recordAppEvent} from './notice-actions';
import {atMost, optionalDate, requiredText} from './validation';
import {recordDriftBeforeEdit} from './score-history';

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
  /** The deadline's day is over in the contract's time zone (lists use this, not the UTC date). */
  isDeadlinePassed: boolean;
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
  const isPassed = deadline !== null && isDeadlinePassed(deadline, fields.timeZone, now);
  return {
    ...rest,
    cancellationDeadline: deadline,
    isDeadlineManual: deadlineOverride !== null,
    isDeadlinePassed: isPassed,
    isOverdue: isPassed && decision === null,
    decision,
  };
}

/**
 * How pressing an undecided cancellation deadline is, in the contract's time zone: high once it
 * has passed (it stays until someone decides), medium within 30 days, low within 90. Null when
 * there is no deadline, it is decided, or it is further off. The Deadline notice ([34]) and the
 * licence score ([36]) both read it.
 */
export function deadlineSeverity(contract: ContractSummary | null, now: Date): EnteredNoticeSeverity | null {
  const deadline = contract?.cancellationDeadline;
  if (!contract || !deadline || contract.decision) {
    return null;
  }
  const today = todayIn(contract.timeZone, now);
  if (deadline > addDaysIso(today, DEADLINE_NOTICE_DAYS)) {
    return null;
  }
  if (contract.isOverdue) {
    return NOTICE_SEVERITY.high;
  }
  return deadline <= addDaysIso(today, DEADLINE_NOTICE_SOON_DAYS) ? NOTICE_SEVERITY.medium : NOTICE_SEVERITY.low;
}

/** [36] What the licence score reads about the contract: its deadline when it is pressing, else null. */
export function deadlineFacts(contract: ContractSummary | null, now: Date): DeadlineFacts | null {
  const severity = deadlineSeverity(contract, now);
  return contract?.cancellationDeadline && severity ? {on: contract.cancellationDeadline, severity, isOverdue: contract.isOverdue} : null;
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
    .orderBy(appContracts.appId, desc(appContracts.seq));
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
    .orderBy(desc(appContracts.seq));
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
    .orderBy(desc(appContracts.seq))
    .limit(1);
  return row;
}

/**
 * Checks a contract sent by a client. A field left out keeps its current value (or its
 * default with no contract yet: no dates, no auto-renew, UTC); null clears it.
 */
export function validateContract(input: ContractInput, current: ContractFields = NO_CONTRACT): ContractFields {
  const keep = <K extends keyof ContractFields>(key: K) => (input[key] === undefined ? current[key] : input[key]);
  const renewalDate = optionalDate(keep('renewalDate'), 'renewal date');
  const deadlineOverride = optionalDate(keep('deadlineOverride'), 'cancellation deadline set by hand');
  const period = keep('noticePeriodDays') ?? null;
  if (period !== null && !(Number.isInteger(period) && (period as number) >= 0 && (period as number) <= CONTRACT_NOTICE_PERIOD_MAX_DAYS)) {
    throw new ValidationError(`Notice period: a whole number of days from 0 to ${CONTRACT_NOTICE_PERIOD_MAX_DAYS}`);
  }
  const isAutoRenew = keep('isAutoRenew');
  if (typeof isAutoRenew !== 'boolean') {
    throw new ValidationError('Auto-renew: true or false');
  }
  const typed = keep('timeZone');
  const timeZone = typeof typed === 'string' ? canonicalTimeZone(typed) : null;
  if (!timeZone) {
    throw new ValidationError('Time zone: choose one from the list, such as Europe/London, or UTC');
  }
  if (renewalDate && deadlineOverride && deadlineOverride > renewalDate) {
    throw new ValidationError('Cancellation deadline: it must be on or before the renewal date');
  }
  return {renewalDate, isAutoRenew, noticePeriodDays: period as number | null, timeZone, deadlineOverride};
}

const isSameContract = (a: ContractFields, b: ContractFields) =>
  a.renewalDate === b.renewalDate && a.isAutoRenew === b.isAutoRenew && a.noticePeriodDays === b.noticePeriodDays && a.timeZone === b.timeZone && a.deadlineOverride === b.deadlineOverride;

/** The current contract's fields, or none recorded. */
export async function currentContractFields(tx: AppDatabase, workspaceId: string, appId: string): Promise<ContractFields | null> {
  const row = await currentContract(tx, workspaceId, appId);
  return row ? fieldsOf(row) : null;
}

/** Adds a version, unless it is the same as the current one (no duplicate history rows). */
export async function insertVersion(tx: AppDatabase, workspaceId: string, appId: string, fields: ContractFields, current: ContractFields | null, actor: Actor): Promise<void> {
  if (current && isSameContract(current, fields)) {
    return;
  }
  await tx.insert(appContracts).values({id: newId(), workspaceId, appId, ...fields, createdBy: actor.name, createdByUserId: actor.userId ?? null});
}

/**
 * Writes a new contract version and makes the app's own dates follow it: the renewal
 * date, and the cancellation deadline as the notice deadline, with its alerts. Runs
 * inside the caller's transaction, with the app's row locked.
 */
async function writeVersion(tx: AppDatabase, workspaceId: string, appId: string, fields: ContractFields, current: ContractFields | null, actor: Actor, today: string): Promise<void> {
  const [before] = await tx.select({noticeDeadline: apps.noticeDeadline}).from(apps).where(eq(apps.id, appId));
  const deadline = cancellationDeadline(fields);
  await insertVersion(tx, workspaceId, appId, fields, current, actor);
  await tx.update(apps).set({renewalDate: fields.renewalDate, noticeDeadline: deadline}).where(eq(apps.id, appId));
  if (before?.noticeDeadline !== deadline) {
    await removeScheduledAlerts(tx, workspaceId, appId);
    if (deadline) {
      await scheduleAlerts(tx, workspaceId, appId, deadline, today);
    }
  }
}

/** Saves a new version of an active app's contract (the Licences tab, or the API); left-out fields keep their values. */
export async function saveContract(db: AppDatabase, workspaceId: string, appId: string, input: ContractInput, actor: Actor, today = todayIso()): Promise<void> {
  await recordDriftBeforeEdit(db, workspaceId, appId);
  await db.transaction(async (tx) => {
    await lockActiveApp(tx, workspaceId, appId);
    const current = await currentContractFields(tx, workspaceId, appId);
    await writeVersion(tx, workspaceId, appId, validateContract(input, current ?? undefined), current, actor, today);
  });
}

/**
 * The contract after the app's own renewal date or notice deadline is edited (the app
 * form, or the apps API), or null when neither changed. Like the migration: a notice
 * deadline with a renewal date becomes the notice period (the gap), one without a
 * renewal date is a deadline set by hand, and clearing it clears both. A new renewal
 * date moves a worked-out deadline.
 */
export function contractAfterAppEdit(
  current: ContractFields | null,
  before: {renewalDate: string | null; noticeDeadline: string | null},
  after: {renewalDate: string | null; noticeDeadline: string | null},
): ContractFields | null {
  const isRenewalChanged = after.renewalDate !== before.renewalDate;
  const isDeadlineChanged = after.noticeDeadline !== before.noticeDeadline;
  if (!isRenewalChanged && !isDeadlineChanged) {
    return null;
  }
  const fields: ContractFields = {...(current ?? NO_CONTRACT), renewalDate: after.renewalDate};
  // A deadline kept while the renewal date is cleared is now one set by hand.
  if (isDeadlineChanged || !after.renewalDate) {
    const gap = after.renewalDate && after.noticeDeadline ? daysBetween(after.noticeDeadline, after.renewalDate) : null;
    const isPeriod = gap !== null && gap >= 0 && gap <= CONTRACT_NOTICE_PERIOD_MAX_DAYS;
    fields.noticePeriodDays = isPeriod ? gap : null;
    fields.deadlineOverride = isPeriod ? null : after.noticeDeadline;
  }
  if (fields.renewalDate && fields.deadlineOverride && fields.deadlineOverride > fields.renewalDate) {
    fields.deadlineOverride = null;
  }
  return fields;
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
  await recordDriftBeforeEdit(db, workspaceId, appId);
  await db.transaction(async (tx) => {
    await lockActiveApp(tx, workspaceId, appId);
    const current = await currentContract(tx, workspaceId, appId);
    const deadline = current ? cancellationDeadline(fieldsOf(current)) : null;
    if (!current || !deadline) {
      throw new ValidationError('Decision: this application has no cancellation deadline to decide on. Add the contract first.');
    }
    await tx.insert(contractDecisions).values({id: newId(), workspaceId, appId, contractId: current.id, deadline, decision, note, decidedBy: actor.name, decidedByUserId: actor.userId ?? null, decidedAt: now});
    // Decided: the reminders for this deadline are no longer needed (a new deadline schedules its own).
    await removeScheduledAlerts(tx, workspaceId, appId);
    await recordAppEvent(tx, workspaceId, appId, {action: AUDIT_ACTION.contractDecided, actor, fromValue: deadline, toValue: decision, note}, now);
  });
}
