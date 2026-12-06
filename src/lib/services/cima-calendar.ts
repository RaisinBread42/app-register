import {and, asc, desc, eq, gte, inArray, isNull, lt, lte, ne, or, sql} from 'drizzle-orm';
import {
  API_QUERY,
  ARRANGEMENT_STATUS,
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  BOARD_ACTION_STATUS,
  CADENCE_BASIS,
  CALENDAR_CADENCE_CLAUSE,
  CALENDAR_DELIVERY_LIST_LIMIT,
  CALENDAR_ESCALATION_OFFSET_DAYS,
  CALENDAR_KIND,
  CALENDAR_KINDS,
  CALENDAR_RECURRENCE,
  CALENDAR_REMINDER_KIND,
  CALENDAR_REMINDER_MAX_DAYS,
  CALENDAR_REMINDERS_MAX,
  CALENDAR_SOURCE,
  CALENDAR_STATES,
  CIMA_TAB,
  DELIVERY_MAX_ATTEMPTS,
  DELIVERY_STATUS,
  EMAIL_PROVIDER,
  ENTITY_ACTION,
  ENTITY_ROLE,
  FINDING_STATUS,
  MEMBER_ROLE,
  NOTICE_ALERT_OFFSET_DAYS,
  OBLIGATION_STATUS,
  PRODUCT_NAME,
  SECURITY_CLAUSE_CADENCE,
  cimaEntityRoute,
  type CadenceClause,
  type CalendarKind,
  type CalendarRecurrence,
  type CalendarReminderKind,
  type CalendarSource,
  type CalendarState,
  type DeliveryStatus,
  type EmailProvider,
  type SecurityArea,
} from '@/lib/constants';
import {calendarState, dueOffsets, filterCalendar, type CalendarFilter} from '@/lib/cima/calendar';
import {monthEndOf} from '@/lib/cima/assessment-cycle';
import {daysBetween, todayIn} from '@/lib/contract-dates';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {
  auditEvents,
  cimaAgreementObligations,
  cimaAgreements,
  cimaAgreementVersions,
  cimaArrangements,
  cimaBoardActions,
  cimaBoardDecisions,
  cimaCalendarReminderOffsets,
  cimaCalendarReminders,
  cimaCalendarTasks,
  cimaProviders,
  findings,
  legalEntities,
  legalEntityRoles,
  memberships,
  recoveryExercises,
  users,
} from '@/lib/db/schema';
import type {EmailPort} from '@/lib/email';
import {addDaysIso} from '@/lib/notice-alerts';
import {actorColumns, type Actor} from './actor';
import {assessmentCycle} from './cima-assessment-cycle';
import {contractReminders, noticeDeadlineOf} from './cima-contracts';
import {taskViews} from './cima-security';
import {errorCode, NotFoundError, ValidationError} from './errors';
import {assertEntityAccess, type EntityCaller} from './legal-entities';
import {deliveryErrorName, nextAttemptAfter, staleClaimBefore} from './notice-alert-send';
import {hasDemoData} from './workspaces';

/**
 * [102] The CIMA calendar (spec F11, T11, S06): one list of every dated thing a legal entity owes, read from the registers
 * that hold the dates ([94]–[104]); nothing is copied but a task row per record and due date that points back to it.
 *
 * The daily job (`POST /api/notice-alerts/send`, every workspace, [110]) runs `sendDueCalendarReminders`:
 * 1. A `sending` claim older than DELIVERY_STALE_MINUTES becomes `interrupted` (it may have gone out; a person retries it).
 * 2. Each open entity's tasks are brought in line with its registers: a new date makes a task (unique per record and
 *    date, so concurrent runs make one), a date that moved, was done or was switched off closes its task.
 * 3. Each open task whose reminder day has come, in its own time zone, gets one reminder per compliance owner; earlier
 *    ones it supersedes are recorded as skipped. An overdue task escalates once, to its compliance owners and the
 *    workspace's admins. Each row is unique per task, recipient and offset: a retry or a second run never queues another.
 * 4. Each pending reminder, and each failed one whose wait is over, is claimed, checked again and sent: the email holds
 *    only the due day and a link, never the task's name, the entity's name or any evidence. A failure keeps the error's
 *    name and waits 1, 2, 4, 8 hours (the notice alerts' backoff). Every delivery and failure is logged.
 */

export type CalendarItem = {
  kind: CalendarKind;
  source: CalendarSource;
  sourceId: string;
  /** The record's own words (a provider and service, an agreement, a finding...); null where the source names it. */
  title: string | null;
  /** [103] The security area of a testing task, named by the page. */
  area: SecurityArea | null;
  dueOn: string | null;
  state: CalendarState;
  recurrence: CalendarRecurrence;
  /** Months between occurrences of a `months` recurrence. */
  cadenceMonths: number | null;
  /** AC3: the verified clause its cadence cites; null is labelled policy. */
  clause: CadenceClause | null;
  /** The task the daily run made for this date, and when it escalated; null before the first run. */
  taskId: string | null;
  escalatedAt: Date | null;
};

export type CalendarDelivery = {
  id: string;
  taskId: string;
  taskKind: CalendarKind;
  dueOn: string;
  kind: CalendarReminderKind;
  offsetDays: number;
  /** The recipient's name; null once their account was removed. Never their address. */
  recipient: string | null;
  status: DeliveryStatus;
  attempts: number;
  lastError: string | null;
  nextAttemptAt: Date | null;
  sentAt: Date | null;
  provider: EmailProvider | null;
  createdAt: Date;
};

export type CalendarReminders = {offsetDays: number[]; isDefault: boolean};

export type CalendarView = {
  timeZone: string;
  today: string;
  items: CalendarItem[];
  reminders: CalendarReminders;
  /** Nobody holds the compliance owner role: reminders go to nobody (a gap, shown). */
  hasNoRecipient: boolean;
  deliveries: CalendarDelivery[];
};

export type CalendarSendResult = {entities: number; tasksOpened: number; tasksClosed: number; queued: number; escalated: number; sent: number; failed: number; skipped: number; interrupted: number};

export type CalendarSendOptions = {email: EmailPort; from: string; appUrl?: string; now?: Date; provider?: EmailProvider};

/** Why a reminder was not sent, as the calendar shows it. */
const SKIPPED = {
  superseded: 'Not sent: a later reminder for the same task was due',
  closed: 'Not sent: the task was done, moved or switched off',
  archived: 'Not sent: the legal entity was archived',
  passed: 'Not sent: the due day passed before it could be sent',
  notRecipient: 'Not sent: no longer a recipient',
} as const;
const INTERRUPTED = 'Interrupted while sending: it may or may not have gone out';
const DELIVERY_NOT_FOUND = 'No failed or interrupted reminder with this id';
const IN_WRITE = {isLocked: true};
/** Sorts after every ISO date, so items with no date (gaps) come last. */
const UNDATED_LAST = '9999';

type EntityRow = {id: string; timeZone: string; archivedAt: Date | null};
type TaskRow = typeof cimaCalendarTasks.$inferSelect;
type Dated = Omit<CalendarItem, 'state' | 'taskId' | 'escalatedAt'>;

const keyOf = (item: {source?: CalendarSource; sourceKind?: CalendarSource; sourceId: string; dueOn: string | null}) => `${item.source ?? item.sourceKind}:${item.sourceId}:${item.dueOn ?? ''}`;

const item = (kind: CalendarKind, source: CalendarSource, sourceId: string, dueOn: string | null, fields: Partial<Dated> = {}): Dated => ({
  kind,
  source,
  sourceId,
  dueOn,
  title: null,
  area: null,
  recurrence: CALENDAR_RECURRENCE.event,
  cadenceMonths: null,
  clause: CALENDAR_CADENCE_CLAUSE[source],
  ...fields,
});

/** [101] The annual self-assessment's cycle in hand (a gap without a schedule), and the monthly board pack while the schedule has it on. */
async function assessmentItems(db: AppDatabase, workspaceId: string, entityId: string, today: string): Promise<Dated[]> {
  const cycle = await assessmentCycle(db, workspaceId, entityId, today);
  const assessment = item(CALENDAR_KIND.assessment, CALENDAR_SOURCE.assessmentSchedule, cycle.schedule?.id ?? entityId, cycle.dueOn, {recurrence: CALENDAR_RECURRENCE.annual});
  // The board pack is switched on and off with the schedule; without one, nothing is set up yet.
  if (!cycle.schedule?.hasMonthlyBoardPack) {
    return [assessment];
  }
  // The month's pack is done once a board decision is recorded in it; then next month's is due.
  const monthEnd = monthEndOf(today);
  const [decided] = await db
    .select({id: cimaBoardDecisions.id})
    .from(cimaBoardDecisions)
    .where(and(eq(cimaBoardDecisions.workspaceId, workspaceId), eq(cimaBoardDecisions.entityId, entityId), gte(cimaBoardDecisions.decidedOn, `${monthEnd.slice(0, 8)}01`), lte(cimaBoardDecisions.decidedOn, monthEnd)))
    .limit(1);
  const dueOn = decided ? monthEndOf(addDaysIso(monthEnd, 1)) : monthEnd;
  return [assessment, item(CALENDAR_KIND.boardReporting, CALENDAR_SOURCE.boardPack, entityId, dueOn, {recurrence: CALENDAR_RECURRENCE.monthly})];
}

/** [97] Each arrangement still in force with a next review date. */
async function vendorReviewItems(db: AppDatabase, workspaceId: string, entityId: string): Promise<Dated[]> {
  const rows = await db
    .select({id: cimaArrangements.id, service: cimaArrangements.service, provider: cimaProviders.legalName, nextReviewOn: cimaArrangements.nextReviewOn})
    .from(cimaArrangements)
    .innerJoin(cimaProviders, eq(cimaProviders.id, cimaArrangements.providerId))
    .where(and(eq(cimaArrangements.workspaceId, workspaceId), eq(cimaArrangements.entityId, entityId), ne(cimaArrangements.status, ARRANGEMENT_STATUS.terminated)));
  return rows.filter((row) => row.nextReviewOn !== null).map((row) => item(CALENDAR_KIND.vendorReview, CALENDAR_SOURCE.arrangement, row.id, row.nextReviewOn, {title: `${row.provider}: ${row.service}`}));
}

/** [98] Each agreement's notice deadline (its current version) while it has not ended, and each open obligation. */
async function contractItems(db: AppDatabase, workspaceId: string, entityId: string, today: string): Promise<Dated[]> {
  const [versions, obligations] = await Promise.all([
    db
      .select({agreementId: cimaAgreementVersions.agreementId, title: cimaAgreements.title, endsOn: cimaAgreementVersions.endsOn, noticePeriodDays: cimaAgreementVersions.noticePeriodDays})
      .from(cimaAgreementVersions)
      .innerJoin(cimaAgreements, eq(cimaAgreements.id, cimaAgreementVersions.agreementId))
      .where(and(eq(cimaAgreementVersions.workspaceId, workspaceId), eq(cimaAgreementVersions.entityId, entityId)))
      .orderBy(desc(cimaAgreementVersions.seq)),
    db
      .select({id: cimaAgreementObligations.id, description: cimaAgreementObligations.description, dueOn: cimaAgreementObligations.dueOn})
      .from(cimaAgreementObligations)
      .where(and(eq(cimaAgreementObligations.workspaceId, workspaceId), eq(cimaAgreementObligations.entityId, entityId), eq(cimaAgreementObligations.status, OBLIGATION_STATUS.open))),
  ]);
  const current = [...new Map(versions.reverse().map((version) => [version.agreementId, version])).values()];
  const notices = current.flatMap((version) => {
    const deadline = noticeDeadlineOf(version);
    return deadline && version.endsOn && version.endsOn >= today ? [item(CALENDAR_KIND.contractNotice, CALENDAR_SOURCE.agreement, version.agreementId, deadline, {title: version.title})] : [];
  });
  return [...notices, ...obligations.map((row) => item(CALENDAR_KIND.contractNotice, CALENDAR_SOURCE.obligation, row.id, row.dueOn, {title: row.description}))];
}

/** [103] Each security evidence task on its cadence (never evidenced: a gap), and [104] each recovery exercise not yet recorded. */
async function testingItems(db: AppDatabase, workspaceId: string, entityId: string, today: string): Promise<Dated[]> {
  const [{tasks}, exercises] = await Promise.all([
    taskViews(db, workspaceId, entityId, today),
    db
      .select({id: recoveryExercises.id, title: recoveryExercises.title, scheduledOn: recoveryExercises.scheduledOn})
      .from(recoveryExercises)
      .where(and(eq(recoveryExercises.workspaceId, workspaceId), eq(recoveryExercises.entityId, entityId), isNull(recoveryExercises.recordedAt))),
  ]);
  const security = tasks.map((task) => {
    const clause = task.cadenceBasis === CADENCE_BASIS.clause ? (SECURITY_CLAUSE_CADENCE[task.area] ?? null) : null;
    const cadence = {area: task.area, recurrence: CALENDAR_RECURRENCE.months, cadenceMonths: task.cadenceInForceMonths, clause: clause && {sourceId: clause.sourceId, clauseRef: clause.clauseRef}};
    return item(CALENDAR_KIND.testing, CALENDAR_SOURCE.securityTask, task.id, task.dueOn, cadence);
  });
  return [...security, ...exercises.map((row) => item(CALENDAR_KIND.testing, CALENDAR_SOURCE.recoveryExercise, row.id, row.scheduledOn, {title: row.title}))];
}

/** [95] Each open finding with a remediation date, and [101] each board action not yet verified with a due date. */
async function remediationItems(db: AppDatabase, workspaceId: string, entityId: string): Promise<Dated[]> {
  const [open, actions] = await Promise.all([
    db
      .select({id: findings.id, title: findings.title, dueOn: findings.dueOn})
      .from(findings)
      .where(and(eq(findings.workspaceId, workspaceId), eq(findings.entityId, entityId), eq(findings.status, FINDING_STATUS.open))),
    db
      .select({id: cimaBoardActions.id, title: cimaBoardActions.title, dueOn: cimaBoardActions.dueOn})
      .from(cimaBoardActions)
      .where(and(eq(cimaBoardActions.workspaceId, workspaceId), eq(cimaBoardActions.entityId, entityId), ne(cimaBoardActions.status, BOARD_ACTION_STATUS.verified))),
  ]);
  return [
    ...open.filter((row) => row.dueOn !== null).map((row) => item(CALENDAR_KIND.remediation, CALENDAR_SOURCE.finding, row.id, row.dueOn, {title: row.title})),
    ...actions.filter((row) => row.dueOn !== null).map((row) => item(CALENDAR_KIND.remediation, CALENDAR_SOURCE.boardAction, row.id, row.dueOn, {title: row.title})),
  ];
}

/** AC1: every dated thing the entity owes, read from its registers on `today`: soonest first, gaps (no date) last. */
async function calendarItems(db: AppDatabase, workspaceId: string, entityId: string, today: string): Promise<Dated[]> {
  const groups = await Promise.all([
    assessmentItems(db, workspaceId, entityId, today),
    vendorReviewItems(db, workspaceId, entityId),
    contractItems(db, workspaceId, entityId, today),
    testingItems(db, workspaceId, entityId, today),
    remediationItems(db, workspaceId, entityId),
  ]);
  return groups.flat().sort((a, b) => (a.dueOn ?? UNDATED_LAST).localeCompare(b.dueOn ?? UNDATED_LAST) || a.kind.localeCompare(b.kind) || a.sourceId.localeCompare(b.sourceId));
}

async function entityRow(db: AppDatabase, workspaceId: string, entityId: string): Promise<EntityRow> {
  const [row] = isUuid(entityId)
    ? await db.select({id: legalEntities.id, timeZone: legalEntities.timeZone, archivedAt: legalEntities.archivedAt}).from(legalEntities).where(and(eq(legalEntities.workspaceId, workspaceId), eq(legalEntities.id, entityId)))
    : [];
  if (!row) {
    throw new NotFoundError('Legal entity not found');
  }
  return row;
}

/** The entity's reminder offsets, largest first; the notice alerts' 90/60/30 when it has set none. */
export async function calendarReminders(db: AppDatabase, workspaceId: string, entityId: string): Promise<CalendarReminders> {
  const rows = await db
    .select({offsetDays: cimaCalendarReminderOffsets.offsetDays})
    .from(cimaCalendarReminderOffsets)
    .where(and(eq(cimaCalendarReminderOffsets.workspaceId, workspaceId), eq(cimaCalendarReminderOffsets.entityId, entityId)))
    .orderBy(desc(cimaCalendarReminderOffsets.offsetDays));
  return rows.length === 0 ? {offsetDays: [...NOTICE_ALERT_OFFSET_DAYS], isDefault: true} : {offsetDays: rows.map((row) => row.offsetDays), isDefault: false};
}

/** People holding the compliance owner role on the entity who are still members of its workspace. */
async function complianceOwners(db: AppDatabase, workspaceId: string, entityId: string): Promise<string[]> {
  const rows = await db
    .select({userId: legalEntityRoles.userId})
    .from(legalEntityRoles)
    .innerJoin(memberships, and(eq(memberships.workspaceId, legalEntityRoles.workspaceId), eq(memberships.userId, legalEntityRoles.userId)))
    .where(and(eq(legalEntityRoles.workspaceId, workspaceId), eq(legalEntityRoles.entityId, entityId), eq(legalEntityRoles.role, ENTITY_ROLE.complianceOwner), isNull(legalEntityRoles.removedAt)));
  return rows.map((row) => row.userId);
}

/** Who a reminder goes to: the compliance owners. An escalation goes to them and to the workspace's admins. Each once. */
async function recipientsFor(db: AppDatabase, workspaceId: string, entityId: string, kind: CalendarReminderKind): Promise<string[]> {
  const owners = await complianceOwners(db, workspaceId, entityId);
  if (kind === CALENDAR_REMINDER_KIND.reminder) {
    return owners;
  }
  const admins = await db.select({userId: memberships.userId}).from(memberships).where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.role, MEMBER_ROLE.admin)));
  return [...new Set([...owners, ...admins.map((row) => row.userId)])].sort();
}

/** The latest reminders of the entity's tasks, newest first (names, never addresses); or the one with `deliveryId`. */
async function listDeliveries(db: AppDatabase, workspaceId: string, entityId: string, deliveryId?: string): Promise<CalendarDelivery[]> {
  return db
    .select({
      id: cimaCalendarReminders.id,
      taskId: cimaCalendarReminders.taskId,
      taskKind: cimaCalendarTasks.kind,
      dueOn: cimaCalendarTasks.dueOn,
      kind: cimaCalendarReminders.kind,
      offsetDays: cimaCalendarReminders.offsetDays,
      recipient: users.name,
      status: cimaCalendarReminders.status,
      attempts: cimaCalendarReminders.attempts,
      lastError: cimaCalendarReminders.lastError,
      nextAttemptAt: cimaCalendarReminders.nextAttemptAt,
      sentAt: cimaCalendarReminders.sentAt,
      provider: cimaCalendarReminders.provider,
      createdAt: cimaCalendarReminders.createdAt,
    })
    .from(cimaCalendarReminders)
    .innerJoin(cimaCalendarTasks, eq(cimaCalendarTasks.id, cimaCalendarReminders.taskId))
    .leftJoin(users, eq(users.id, cimaCalendarReminders.recipientUserId))
    .where(and(eq(cimaCalendarReminders.workspaceId, workspaceId), eq(cimaCalendarReminders.entityId, entityId), ...(deliveryId ? [eq(cimaCalendarReminders.id, deliveryId)] : [])))
    .orderBy(desc(cimaCalendarReminders.createdAt), asc(cimaCalendarReminders.offsetDays))
    .limit(CALENDAR_DELIVERY_LIST_LIMIT);
}

/** AC1: the `kind` and `state` a calendar is filtered by; an unknown one is refused, never ignored. */
export function calendarFilter(query: URLSearchParams): CalendarFilter {
  const kind = query.get(API_QUERY.kind);
  const state = query.get(API_QUERY.state);
  if (kind && !(CALENDAR_KINDS as readonly string[]).includes(kind)) {
    throw new ValidationError(`kind: one of ${CALENDAR_KINDS.join(', ')}`);
  }
  if (state && !(CALENDAR_STATES as readonly string[]).includes(state)) {
    throw new ValidationError(`state: one of ${CALENDAR_STATES.join(', ')}`);
  }
  return {kind: (kind as CalendarKind | null) || null, state: (state as CalendarState | null) || null};
}

/** AC1: the entity's calendar on its today, filtered by kind and state, with its reminder offsets and latest deliveries. Callers check read access. */
export async function getCalendar(db: AppDatabase, workspaceId: string, entityId: string, filter: CalendarFilter = {}, now = new Date()): Promise<CalendarView> {
  const entity = await entityRow(db, workspaceId, entityId);
  const today = todayIn(entity.timeZone, now);
  const [dated, tasks, reminders, owners, deliveries] = await Promise.all([
    calendarItems(db, workspaceId, entityId, today),
    db.select().from(cimaCalendarTasks).where(and(eq(cimaCalendarTasks.workspaceId, workspaceId), eq(cimaCalendarTasks.entityId, entityId), isNull(cimaCalendarTasks.closedAt))),
    calendarReminders(db, workspaceId, entityId),
    complianceOwners(db, workspaceId, entityId),
    listDeliveries(db, workspaceId, entityId),
  ]);
  const byKey = new Map(tasks.map((task) => [keyOf(task), task]));
  const items = dated.map((entry) => {
    const task = byKey.get(keyOf(entry));
    return {...entry, state: calendarState(entry.dueOn, today), taskId: task?.id ?? null, escalatedAt: task?.escalatedAt ?? null};
  });
  return {timeZone: entity.timeZone, today, items: filterCalendar(items, filter), reminders, hasNoRecipient: owners.length === 0, deliveries};
}

async function recordEvent(tx: AppDatabase, workspaceId: string, entityId: string, event: {action: typeof AUDIT_ACTION.calendarRemindersChanged | typeof AUDIT_ACTION.calendarReminderRetried; fromValue: string; toValue: string; note?: string}, actor: Actor, now: Date): Promise<void> {
  await tx.insert(auditEvents).values({id: newId(), workspaceId, occurredAt: now, ...actorColumns(actor), subjectKind: AUDIT_SUBJECT.legalEntity, subjectId: entityId, note: event.note ?? null, ...event});
}

async function assertOpenEntity(tx: AppDatabase, workspaceId: string, entityId: string, caller: EntityCaller): Promise<void> {
  await assertEntityAccess(tx, workspaceId, entityId, caller, ENTITY_ACTION.manage, IN_WRITE);
  const [entity] = await tx.select({archivedAt: legalEntities.archivedAt}).from(legalEntities).where(eq(legalEntities.id, entityId)).for('share');
  if (entity?.archivedAt) {
    throw new ValidationError('This legal entity is archived: its records can no longer be changed');
  }
}

/**
 * F11: the compliance owner or a tenant admin sets how many days before each due day the entity's reminders fall
 * (contract notices keep [98]'s own): 1 to CALENDAR_REMINDERS_MAX whole numbers of days, each from 1 to
 * CALENDAR_REMINDER_MAX_DAYS. The history keeps the earlier and new offsets.
 */
export async function setCalendarReminders(db: AppDatabase, workspaceId: string, entityId: string, input: {offsetDays?: unknown}, actor: Actor, caller: EntityCaller, now = new Date()): Promise<CalendarReminders> {
  const offsets = input.offsetDays;
  if (
    !Array.isArray(offsets) ||
    offsets.length === 0 ||
    offsets.length > CALENDAR_REMINDERS_MAX ||
    offsets.some((days) => typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > CALENDAR_REMINDER_MAX_DAYS)
  ) {
    throw new ValidationError(`Reminders: 1 to ${CALENDAR_REMINDERS_MAX} whole numbers of days, each from 1 to ${CALENDAR_REMINDER_MAX_DAYS}`);
  }
  const after = [...new Set(offsets as number[])].sort((a, b) => b - a);
  await db.transaction(async (tx) => {
    await assertOpenEntity(tx, workspaceId, entityId, caller);
    // Locks the entity's offsets in turn, so two saves never interleave their delete and insert.
    await tx.select({id: legalEntities.id}).from(legalEntities).where(eq(legalEntities.id, entityId)).for('update');
    const before = await calendarReminders(tx, workspaceId, entityId);
    if (!before.isDefault && before.offsetDays.join() === after.join()) {
      return;
    }
    await tx.delete(cimaCalendarReminderOffsets).where(eq(cimaCalendarReminderOffsets.entityId, entityId));
    await tx.insert(cimaCalendarReminderOffsets).values(after.map((offsetDays) => ({id: newId(), workspaceId, entityId, offsetDays})));
    await recordEvent(tx, workspaceId, entityId, {action: AUDIT_ACTION.calendarRemindersChanged, fromValue: before.offsetDays.join(', '), toValue: after.join(', ')}, actor, now);
  });
  return calendarReminders(db, workspaceId, entityId);
}

/**
 * S06: brings the entity's tasks in line with its registers. A new date makes a task (one per record and date: a second
 * run's insert does nothing), a date seen again reopens its task, a date gone closes it. Each change is conditional, so
 * two runs at once never lose one another's update.
 */
async function syncTasks(db: AppDatabase, workspaceId: string, entity: EntityRow, dated: Dated[], now: Date): Promise<{opened: number; closed: number}> {
  const existing = await db.select().from(cimaCalendarTasks).where(and(eq(cimaCalendarTasks.workspaceId, workspaceId), eq(cimaCalendarTasks.entityId, entity.id)));
  const byKey = new Map(existing.map((task) => [keyOf(task), task]));
  const wanted = dated.filter((entry) => entry.dueOn !== null);
  const wantedKeys = new Set(wanted.map(keyOf));
  const fresh = wanted.filter((entry) => !byKey.has(keyOf(entry)));
  const opened = fresh.length
    ? await db
        .insert(cimaCalendarTasks)
        .values(fresh.map((entry) => ({id: newId(), workspaceId, entityId: entity.id, kind: entry.kind, sourceKind: entry.source, sourceId: entry.sourceId, dueOn: entry.dueOn!, timeZone: entity.timeZone})))
        .onConflictDoNothing()
        .returning({id: cimaCalendarTasks.id})
    : [];
  const reopen = existing.filter((task) => task.closedAt !== null && wantedKeys.has(keyOf(task))).map((task) => task.id);
  if (reopen.length) {
    await db.update(cimaCalendarTasks).set({closedAt: null}).where(and(inArray(cimaCalendarTasks.id, reopen), sql`${cimaCalendarTasks.closedAt} is not null`));
  }
  const gone = existing.filter((task) => task.closedAt === null && !wantedKeys.has(keyOf(task))).map((task) => task.id);
  const closed = gone.length ? await db.update(cimaCalendarTasks).set({closedAt: now}).where(and(inArray(cimaCalendarTasks.id, gone), isNull(cimaCalendarTasks.closedAt))).returning({id: cimaCalendarTasks.id}) : [];
  return {opened: opened.length, closed: closed.length};
}

/**
 * T11: queues the reminders whose day has come for each open task (the latest one per recipient; earlier ones it
 * supersedes are recorded as skipped), and the one escalation of each overdue task. Unique per task, recipient and
 * offset, so a retry, a second run or a run at the same time queues nothing twice.
 */
async function queueDue(db: AppDatabase, workspaceId: string, entityId: string, now: Date): Promise<{queued: number; escalated: number}> {
  const tasks = await db.select().from(cimaCalendarTasks).where(and(eq(cimaCalendarTasks.workspaceId, workspaceId), eq(cimaCalendarTasks.entityId, entityId), isNull(cimaCalendarTasks.closedAt)));
  const [calendar, contract, owners, escalateTo] = await Promise.all([
    calendarReminders(db, workspaceId, entityId),
    contractReminders(db, workspaceId, entityId),
    recipientsFor(db, workspaceId, entityId, CALENDAR_REMINDER_KIND.reminder),
    recipientsFor(db, workspaceId, entityId, CALENDAR_REMINDER_KIND.escalation),
  ]);
  let queued = 0;
  let escalated = 0;
  for (const task of tasks) {
    const today = todayIn(task.timeZone, now);
    const base = {workspaceId, entityId, taskId: task.id};
    if (today > task.dueOn) {
      const rows = escalateTo.map((recipientUserId) => ({...base, id: newId(), recipientUserId, kind: CALENDAR_REMINDER_KIND.escalation, offsetDays: CALENDAR_ESCALATION_OFFSET_DAYS}));
      queued += rows.length ? (await db.insert(cimaCalendarReminders).values(rows).onConflictDoNothing().returning({id: cimaCalendarReminders.id})).length : 0;
      const marked = await db.update(cimaCalendarTasks).set({escalatedAt: now}).where(and(eq(cimaCalendarTasks.id, task.id), isNull(cimaCalendarTasks.escalatedAt))).returning({id: cimaCalendarTasks.id});
      escalated += marked.length;
      continue;
    }
    const [latest, ...superseded] = dueOffsets(task.dueOn, today, task.sourceKind === CALENDAR_SOURCE.agreement ? contract.offsetDays : calendar.offsetDays);
    if (latest === undefined || owners.length === 0) {
      continue;
    }
    const rows = owners.flatMap((recipientUserId) => [
      {...base, id: newId(), recipientUserId, kind: CALENDAR_REMINDER_KIND.reminder, offsetDays: latest},
      ...superseded.map((offsetDays) => ({...base, id: newId(), recipientUserId, kind: CALENDAR_REMINDER_KIND.reminder, offsetDays, status: DELIVERY_STATUS.skipped, lastError: SKIPPED.superseded})),
    ]);
    const inserted = await db.insert(cimaCalendarReminders).values(rows).onConflictDoNothing().returning({status: cimaCalendarReminders.status});
    queued += inserted.filter((row) => row.status === DELIVERY_STATUS.pending).length;
  }
  return {queued, escalated};
}

/** Pending reminders, and failed ones whose wait is over with tries left. */
function retryableNow(now: Date) {
  return or(
    eq(cimaCalendarReminders.status, DELIVERY_STATUS.pending),
    and(eq(cimaCalendarReminders.status, DELIVERY_STATUS.failed), lte(cimaCalendarReminders.nextAttemptAt, now), lt(cimaCalendarReminders.attempts, DELIVERY_MAX_ATTEMPTS)),
  );
}

/** Only the run that holds the claim may finish it: a row another run marked interrupted meanwhile stays so. */
const stillMine = (id: string, claimedAt: Date) => and(eq(cimaCalendarReminders.id, id), eq(cimaCalendarReminders.status, DELIVERY_STATUS.sending), eq(cimaCalendarReminders.claimedAt, claimedAt));

type Claimed = typeof cimaCalendarReminders.$inferSelect;

/** Why a claimed reminder must not go out now, or null when it should. */
async function reasonNotToSend(db: AppDatabase, workspaceId: string, claimed: Claimed, task: TaskRow, archivedAt: Date | null, now: Date): Promise<string | null> {
  if (archivedAt) {
    return SKIPPED.archived;
  }
  if (task.closedAt) {
    return SKIPPED.closed;
  }
  if (claimed.kind === CALENDAR_REMINDER_KIND.reminder) {
    if (todayIn(task.timeZone, now) > task.dueOn) {
      return SKIPPED.passed;
    }
    const [later] = await db
      .select({id: cimaCalendarReminders.id})
      .from(cimaCalendarReminders)
      .where(
        and(
          eq(cimaCalendarReminders.taskId, claimed.taskId),
          claimed.recipientUserId ? eq(cimaCalendarReminders.recipientUserId, claimed.recipientUserId) : isNull(cimaCalendarReminders.recipientUserId),
          gte(cimaCalendarReminders.offsetDays, 0),
          lt(cimaCalendarReminders.offsetDays, claimed.offsetDays),
          ne(cimaCalendarReminders.status, DELIVERY_STATUS.skipped),
        ),
      )
      .limit(1);
    if (later) {
      return SKIPPED.superseded;
    }
  }
  const recipients = await recipientsFor(db, workspaceId, task.entityId, claimed.kind);
  return claimed.recipientUserId && recipients.includes(claimed.recipientUserId) ? null : SKIPPED.notRecipient;
}

const days = (count: number) => `${count} ${count === 1 ? 'day' : 'days'}`;

/**
 * AC4: the email names no record, no entity and no evidence: only the due day, how far away it is, and a link to the
 * calendar, where the signed-in recipient sees what the task is.
 */
function buildMessage(facts: {email: string; entityId: string; dueOn: string; kind: CalendarReminderKind}, from: string, today: string, appUrl: string | undefined) {
  const link = `${(appUrl ?? '').replace(/\/$/, '')}${cimaEntityRoute(facts.entityId, CIMA_TAB.calendar)}`;
  const daysLeft = daysBetween(today, facts.dueOn);
  const isEscalation = facts.kind === CALENDAR_REMINDER_KIND.escalation;
  const subject = isEscalation ? 'CIMA calendar: a task is overdue' : daysLeft === 0 ? 'CIMA calendar: a task is due today' : `CIMA calendar: a task is due in ${days(daysLeft)}`;
  const what = isEscalation
    ? `A task on a CIMA calendar you look after was due on ${facts.dueOn} and is overdue. It is escalated to you as a compliance owner or a workspace admin.`
    : `A task on a CIMA calendar you look after is due on ${facts.dueOn}${daysLeft === 0 ? ' (today)' : ` (${days(daysLeft)} away)`}.`;
  const lines = [`${PRODUCT_NAME} reminder`, '', what, 'This email names no record and carries no evidence: sign in to see the task.', '', `Open the calendar: ${link}`];
  return {from, to: [facts.email], subject, text: lines.join('\n')};
}

/** Claims one reminder (so no other run sends it), checks it is still right to send, sends it, and records the outcome. */
async function sendOne(db: AppDatabase, workspaceId: string, id: string, options: CalendarSendOptions, now: Date, claimedAt: Date): Promise<DeliveryStatus | null> {
  const [claimed] = await db
    .update(cimaCalendarReminders)
    .set({status: DELIVERY_STATUS.sending, claimedAt, attempts: sql`${cimaCalendarReminders.attempts} + 1`})
    .where(and(eq(cimaCalendarReminders.id, id), retryableNow(now)))
    .returning();
  if (!claimed) {
    return null;
  }
  const [row] = await db
    .select({task: cimaCalendarTasks, archivedAt: legalEntities.archivedAt})
    .from(cimaCalendarTasks)
    .innerJoin(legalEntities, eq(legalEntities.id, cimaCalendarTasks.entityId))
    .where(eq(cimaCalendarTasks.id, claimed.taskId));
  const [recipient] = claimed.recipientUserId ? await db.select({email: users.email}).from(users).where(eq(users.id, claimed.recipientUserId)) : [];
  const reason = await reasonNotToSend(db, workspaceId, claimed, row.task, row.archivedAt, now);
  if (reason || !recipient) {
    await db.update(cimaCalendarReminders).set({status: DELIVERY_STATUS.skipped, lastError: reason ?? SKIPPED.notRecipient, nextAttemptAt: null}).where(stillMine(id, claimedAt));
    console.info('cima calendar reminder skipped', {deliveryId: id, taskId: claimed.taskId});
    return DELIVERY_STATUS.skipped;
  }
  try {
    await options.email.send(buildMessage({email: recipient.email, entityId: row.task.entityId, dueOn: row.task.dueOn, kind: claimed.kind}, options.from, todayIn(row.task.timeZone, now), options.appUrl));
  } catch (error: unknown) {
    const name = deliveryErrorName(error);
    await db.update(cimaCalendarReminders).set({status: DELIVERY_STATUS.failed, lastError: name, nextAttemptAt: nextAttemptAfter(claimed.attempts, now)}).where(stillMine(id, claimedAt));
    console.error('cima calendar reminder failed', {deliveryId: id, taskId: claimed.taskId, attempts: claimed.attempts, name});
    return DELIVERY_STATUS.failed;
  }
  // The provider took it: it must never be sent again. If recording that fails, the claim stays and later reads as
  // interrupted, for a person to check, rather than failed and resent.
  try {
    await db
      .update(cimaCalendarReminders)
      .set({status: DELIVERY_STATUS.sent, sentAt: now, lastError: null, nextAttemptAt: null, provider: options.provider ?? EMAIL_PROVIDER.sink})
      .where(stillMine(id, claimedAt));
    console.info('cima calendar reminder sent', {deliveryId: id, taskId: claimed.taskId, offsetDays: claimed.offsetDays});
  } catch (error: unknown) {
    console.error('cima calendar reminder sent but not recorded', {deliveryId: id, name: (error as Error | undefined)?.name, code: errorCode(error)});
  }
  return DELIVERY_STATUS.sent;
}

/**
 * AC5: the daily job's run for one workspace (the job runs it for every workspace). Brings every open entity's tasks in
 * line, queues what is due and sends it. A workspace holding demo data sends nothing ([38]).
 */
export async function sendDueCalendarReminders(db: AppDatabase, workspaceId: string, options: CalendarSendOptions): Promise<CalendarSendResult> {
  const now = options.now ?? new Date();
  const result: CalendarSendResult = {entities: 0, tasksOpened: 0, tasksClosed: 0, queued: 0, escalated: 0, sent: 0, failed: 0, skipped: 0, interrupted: 0};
  if (await hasDemoData(db, workspaceId)) {
    return result;
  }
  const interrupted = await db
    .update(cimaCalendarReminders)
    .set({status: DELIVERY_STATUS.interrupted, lastError: INTERRUPTED})
    .where(and(eq(cimaCalendarReminders.workspaceId, workspaceId), eq(cimaCalendarReminders.status, DELIVERY_STATUS.sending), lte(cimaCalendarReminders.claimedAt, staleClaimBefore(now))))
    .returning({id: cimaCalendarReminders.id});
  result.interrupted = interrupted.length;
  const entities = await db
    .select({id: legalEntities.id, timeZone: legalEntities.timeZone, archivedAt: legalEntities.archivedAt})
    .from(legalEntities)
    .where(and(eq(legalEntities.workspaceId, workspaceId), isNull(legalEntities.archivedAt)))
    .orderBy(asc(legalEntities.createdAt), asc(legalEntities.id));
  for (const entity of entities) {
    const {opened, closed} = await syncTasks(db, workspaceId, entity, await calendarItems(db, workspaceId, entity.id, todayIn(entity.timeZone, now)), now);
    const {queued, escalated} = await queueDue(db, workspaceId, entity.id, now);
    result.entities += 1;
    result.tasksOpened += opened;
    result.tasksClosed += closed;
    result.queued += queued;
    result.escalated += escalated;
  }
  const ready = await db.select({id: cimaCalendarReminders.id}).from(cimaCalendarReminders).where(and(eq(cimaCalendarReminders.workspaceId, workspaceId), retryableNow(now))).orderBy(asc(cimaCalendarReminders.createdAt));
  // A claim's time moves on with the run, so one made minutes into a long run never looks stale to another run.
  const startedAt = Date.now();
  for (const {id} of ready) {
    const outcome = await sendOne(db, workspaceId, id, options, now, new Date(now.getTime() + Date.now() - startedAt));
    result.sent += outcome === DELIVERY_STATUS.sent ? 1 : 0;
    result.failed += outcome === DELIVERY_STATUS.failed ? 1 : 0;
    result.skipped += outcome === DELIVERY_STATUS.skipped ? 1 : 0;
  }
  return result;
}

/** T11: a person puts a failed or interrupted reminder back in the queue for the next run; one already queued stays as it is. */
export async function retryCalendarDelivery(db: AppDatabase, workspaceId: string, entityId: string, deliveryId: string, actor: Actor, caller: EntityCaller, now = new Date()): Promise<CalendarDelivery> {
  const retryable = [DELIVERY_STATUS.failed, DELIVERY_STATUS.interrupted];
  await db.transaction(async (tx) => {
    await assertOpenEntity(tx, workspaceId, entityId, caller);
    const [row] = isUuid(deliveryId)
      ? await tx
          .select({status: cimaCalendarReminders.status})
          .from(cimaCalendarReminders)
          .where(and(eq(cimaCalendarReminders.workspaceId, workspaceId), eq(cimaCalendarReminders.entityId, entityId), eq(cimaCalendarReminders.id, deliveryId)))
          .for('update')
      : [];
    if (!row) {
      throw new NotFoundError(DELIVERY_NOT_FOUND);
    }
    if (!(retryable as DeliveryStatus[]).includes(row.status)) {
      throw new ValidationError('Only a failed or interrupted reminder can be retried');
    }
    await tx.update(cimaCalendarReminders).set({status: DELIVERY_STATUS.pending, nextAttemptAt: null, attempts: 0, lastError: null}).where(eq(cimaCalendarReminders.id, deliveryId));
    await recordEvent(tx, workspaceId, entityId, {action: AUDIT_ACTION.calendarReminderRetried, fromValue: row.status, toValue: DELIVERY_STATUS.pending, note: deliveryId}, actor, now);
  });
  return getCalendarDelivery(db, workspaceId, deliveryId);
}

/** One reminder as the calendar lists it (an idempotent retry is answered with it again). */
export async function getCalendarDelivery(db: AppDatabase, workspaceId: string, deliveryId: string): Promise<CalendarDelivery> {
  const [row] = isUuid(deliveryId)
    ? await db
        .select({entityId: cimaCalendarReminders.entityId})
        .from(cimaCalendarReminders)
        .where(and(eq(cimaCalendarReminders.workspaceId, workspaceId), eq(cimaCalendarReminders.id, deliveryId)))
    : [];
  const [found] = row ? await listDeliveries(db, workspaceId, row.entityId, deliveryId) : [];
  if (!found) {
    throw new NotFoundError(DELIVERY_NOT_FOUND);
  }
  return found;
}
