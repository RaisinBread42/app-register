import {and, desc, eq, gte, inArray, lt, sql, type SQL} from 'drizzle-orm';
import type {AnyPgColumn} from 'drizzle-orm/pg-core';
import {
  AUDIT_ACTION,
  AUDIT_ACTIONS,
  DEFAULT_HISTORY_PERIOD,
  HISTORY_CHANGE,
  HISTORY_CHANGES,
  HISTORY_EARLIEST_DAY,
  HISTORY_MAX_DAYS,
  HISTORY_PAGE_SIZE,
  HISTORY_PERIOD,
  HISTORY_PERIOD_DAYS,
  HISTORY_PERIODS,
  MATCH_STATUS,
  NOTICE_SEVERITY,
  type AuditAction,
  type HistoryChange,
  type HistoryPeriod,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid} from '@/lib/db/ids';
import {appNoticeMatches, apps, auditEvents, notices} from '@/lib/db/schema';
import {addDaysIso, todayIso} from '@/lib/notice-alerts';
import {ValidationError} from './errors';
import {isOfRemainingRecords, isRegisterEvent, selectAuditEvents, toAuditEventView, type AuditEventView} from './notice-actions';

/**
 * [50] Governance › History: what changed across the portfolio over a period, and who did it. It reads only the
 * append-only audit trail ([26]): every change, including a notice a source opened or resolved, is an event
 * written when it happened, with the severity and reason of that moment. So history never changes after the
 * fact. It is paged with a cursor (time, then event id), so a long period is never read at once. Periods are
 * whole UTC days, both ends included. Names only, never email addresses.
 */

export type HistoryQuery = {
  period?: string | null;
  from?: string | null;
  to?: string | null;
  appId?: string | null;
  ownerId?: string | null;
  change?: string | null;
  before?: string | null;
};

export type HistoryRange = {period: HistoryPeriod; from: string; to: string};

export type HistoryEntry = {change: HistoryChange; event: AuditEventView};

export type HistorySummary = {handled: number; newCritical: number; medianSecondsToHandle: number | null};

/** `total` counts every change the period and filters hold, so a page can say how many it leaves out ([51]). */
export type HistoryPage = {range: HistoryRange; summary: HistorySummary; total: number; entries: HistoryEntry[]; nextCursor: string | null};

/** Each audit action is one kind of change; a status change to handled is "handled" (see changeOf). */
const CHANGE_OF_ACTION: Record<AuditAction, HistoryChange> = {
  [AUDIT_ACTION.noticeOpened]: HISTORY_CHANGE.opened,
  [AUDIT_ACTION.noticeEntered]: HISTORY_CHANGE.opened,
  [AUDIT_ACTION.noticeLinked]: HISTORY_CHANGE.opened,
  [AUDIT_ACTION.noticeResolved]: HISTORY_CHANGE.resolved,
  [AUDIT_ACTION.noticeStatusChanged]: HISTORY_CHANGE.status,
  [AUDIT_ACTION.noticeStatusUndone]: HISTORY_CHANGE.status,
  [AUDIT_ACTION.noticeSnoozeEnded]: HISTORY_CHANGE.status,
  [AUDIT_ACTION.noticeReopened]: HISTORY_CHANGE.status,
  [AUDIT_ACTION.noticeAssigned]: HISTORY_CHANGE.assigned,
  [AUDIT_ACTION.noticeAssignmentUndone]: HISTORY_CHANGE.assigned,
  [AUDIT_ACTION.scoreChanged]: HISTORY_CHANGE.score,
  [AUDIT_ACTION.contractDecided]: HISTORY_CHANGE.decision,
  // [129] A person's risk decision on one advisory, like a decision on a contract.
  [AUDIT_ACTION.notAffectedMarked]: HISTORY_CHANGE.decision,
  [AUDIT_ACTION.notAffectedWithdrawn]: HISTORY_CHANGE.decision,
  [AUDIT_ACTION.appArchived]: HISTORY_CHANGE.archive,
  [AUDIT_ACTION.appUnarchived]: HISTORY_CHANGE.archive,
  // [84] Joining the register, like coming back from the archive.
  [AUDIT_ACTION.appAddedFromSource]: HISTORY_CHANGE.archive,
  [AUDIT_ACTION.appOwnerChanged]: HISTORY_CHANGE.owner,
  [AUDIT_ACTION.appBackupOwnerChanged]: HISTORY_CHANGE.owner,
  [AUDIT_ACTION.alertAcknowledged]: HISTORY_CHANGE.reminder,
  [AUDIT_ACTION.alertRetried]: HISTORY_CHANGE.reminder,
  [AUDIT_ACTION.alertsDryRun]: HISTORY_CHANGE.reminder,
  [AUDIT_ACTION.scoringChanged]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.noticeSummariesChanged]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.notificationsChanged]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.userAdded]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.userRoleChanged]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.userRemoved]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.userSignInLinked]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.userSignedUp]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.userEmailChangeRefused]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.agentApproved]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.agentRevoked]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.agentChanged]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.personDataRemoved]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.workspaceExported]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.sourceCredentialChanged]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.azureConnectionChanged]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.workspaceCreated]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.workspaceRenamed]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.workspacePlanChanged]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.invitationCreated]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.invitationRevoked]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.invitationAccepted]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.shareLinkCreated]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.shareLinkRevoked]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.relationshipAdded]: HISTORY_CHANGE.relationship,
  [AUDIT_ACTION.relationshipRemoved]: HISTORY_CHANGE.relationship,
  // [143] Where its code is read from: a link of the application, like a relationship.
  [AUDIT_ACTION.repositoryLinked]: HISTORY_CHANGE.relationship,
  [AUDIT_ACTION.accessAdded]: HISTORY_CHANGE.access,
  [AUDIT_ACTION.accessRemoved]: HISTORY_CHANGE.access,
  // [93] Never listed here (CIMA_AUDIT_SUBJECTS are left out of the history); a kind only so the map stays complete.
  [AUDIT_ACTION.entityCreated]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.entityChanged]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.entityArchived]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.entityRoleGranted]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.entityRoleRemoved]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.providerAdded]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.providerChanged]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.providerAppLinked]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.arrangementAdded]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.arrangementChanged]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.arrangementTerminated]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.riskAdded]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.riskChanged]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.riskApproved]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.riskPolicyChanged]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.dueDiligenceRecorded]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.dueDiligenceReviewed]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.dueDiligenceExceptionRequested]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.dueDiligenceExceptionApproved]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.agreementAdded]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.agreementChanged]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.agreementVersionAdded]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.clauseRecorded]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.clauseApproved]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.obligationAdded]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.obligationChanged]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.obligationMet]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.contractRemindersChanged]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.packLoaded]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.packReviewed]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.packPublished]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.controlChanged]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.controlApproved]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.entityAssetLinked]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.entityAssetChanged]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.entityAssetRemoved]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.entityAssetEvidenceAdded]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.entityAssetsImported]: HISTORY_CHANGE.workspace,
  // [100] Never listed either: CIMA incidents are read only behind the entity's role check.
  [AUDIT_ACTION.incidentRecorded]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.incidentChanged]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.incidentClassified]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.incidentClosed]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.incidentAlerted]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.incidentCorrected]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.incidentChronologyAdded]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.notificationDrafted]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.notificationExported]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.notificationApproved]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.notificationSent]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.evidenceAdded]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.evidenceChanged]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.evidenceReplaced]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.evidenceReviewed]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.evidenceArchived]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.evidenceHoldChanged]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.evidenceFilesDeleted]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.evidenceScanned]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.evidenceDownloaded]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.evidenceRetentionChanged]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.findingOpened]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.findingChanged]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.findingRetested]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.findingClosed]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.assessmentScheduleSet]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.assessmentStarted]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.assessmentChanged]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.controlAttested]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.assessmentSubmitted]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.assessmentReturned]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.assessmentApproved]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.boardDecisionRecorded]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.boardActionAdded]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.boardActionCompleted]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.boardActionVerified]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.continuityPlanAdded]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.continuityPlanChanged]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.continuityProviderChanged]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.exerciseScheduled]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.exerciseRecorded]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.exitTaskAdded]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.exitTaskCompleted]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.calendarRemindersChanged]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.calendarReminderRetried]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.securityTasksSetUp]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.securityTaskChanged]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.securityCadenceApproved]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.securityResultsImported]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.reportSnapshotGenerated]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.reportSnapshotApproved]: HISTORY_CHANGE.workspace,
  [AUDIT_ACTION.reportExported]: HISTORY_CHANGE.workspace,
};

const CURSOR_SEPARATOR = '~';
const CURSOR_PATTERN = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)~([0-9a-f-]{36})$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The period a query asks for, in whole UTC days; a bad one is a 400. */
export function historyRange(query: HistoryQuery, today = todayIso()): HistoryRange {
  const period = (query.period || DEFAULT_HISTORY_PERIOD) as HistoryPeriod;
  if (!HISTORY_PERIODS.includes(period)) {
    throw new ValidationError(`period must be one of ${HISTORY_PERIODS.join(', ')}`);
  }
  if (period !== HISTORY_PERIOD.custom) {
    return {period, from: addDaysIso(today, 1 - HISTORY_PERIOD_DAYS[period]), to: today};
  }
  const from = validDay(query.from, 'from');
  const to = validDay(query.to, 'to');
  if (from > to) {
    throw new ValidationError('from must be on or before to');
  }
  if (addDaysIso(from, HISTORY_MAX_DAYS) <= to) {
    throw new ValidationError(`A custom period is at most ${HISTORY_MAX_DAYS} days`);
  }
  return {period, from, to};
}

/** A real calendar day, no earlier than HISTORY_EARLIEST_DAY (nothing is older, and early years break date maths). */
function validDay(value: string | null | undefined, name: string): string {
  const isRealDay = Boolean(value && ISO_DATE.test(value) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value));
  if (!value || !isRealDay || value < HISTORY_EARLIEST_DAY) {
    throw new ValidationError(`${name} must be a date (YYYY-MM-DD) from ${HISTORY_EARLIEST_DAY}`);
  }
  return value;
}

type Filters = {appId: string | null; ownerId: string | null; change: HistoryChange | null};

function filtersOf(query: HistoryQuery): Filters {
  for (const [name, value] of [['appId', query.appId], ['ownerId', query.ownerId]] as const) {
    if (value && !isUuid(value)) {
      throw new ValidationError(`${name} must be an id`);
    }
  }
  if (query.change && !HISTORY_CHANGES.includes(query.change as HistoryChange)) {
    throw new ValidationError(`change must be one of ${HISTORY_CHANGES.join(', ')}`);
  }
  return {appId: query.appId?.toLowerCase() || null, ownerId: query.ownerId?.toLowerCase() || null, change: (query.change as HistoryChange) || null};
}

type Cursor = {at: Date; id: string};

function cursorOf(value: string | null | undefined): Cursor | null {
  if (!value) {
    return null;
  }
  const match = CURSOR_PATTERN.exec(value);
  const at = match ? new Date(match[1]) : null;
  if (!match || !at || Number.isNaN(at.getTime()) || at.toISOString() !== match[1]) {
    throw new ValidationError('before must be a cursor from a previous page');
  }
  return {at, id: match[2]};
}

/** Time to the millisecond (what a cursor can carry), then the event id in byte order, as JavaScript compares. */
const at = sql`date_trunc('milliseconds', ${auditEvents.occurredAt})`;
const id = sql`${auditEvents.id}::text collate "C"`;

function beforeCursor(cursor: Cursor | null): SQL | undefined {
  if (!cursor) {
    return undefined;
  }
  const time = sql`${cursor.at.toISOString()}::timestamptz`;
  return sql`(${at} < ${time} or (${at} = ${time} and ${id} < ${cursor.id}))`;
}

/** Changes of one app, or of the apps someone owns now; none of the workspace's own. */
function appFilters(filters: Filters, appIdColumn: AnyPgColumn): (SQL | undefined)[] {
  return [filters.appId ? eq(appIdColumn, filters.appId) : undefined, filters.ownerId ? eq(apps.ownerId, filters.ownerId) : undefined];
}

const isHandled = sql`${auditEvents.action} = ${AUDIT_ACTION.noticeStatusChanged} and ${auditEvents.toValue} = ${MATCH_STATUS.handled}`;

/** The audit events of one kind of change. */
function changeCondition(change: HistoryChange | null): SQL | undefined {
  if (!change) {
    return undefined;
  }
  if (change === HISTORY_CHANGE.handled) {
    return isHandled;
  }
  const actions = AUDIT_ACTIONS.filter((action) => CHANGE_OF_ACTION[action] === change);
  const inActions = inArray(auditEvents.action, actions);
  return change === HISTORY_CHANGE.status ? and(inActions, sql`not (${isHandled})`) : inActions;
}

function changeOf(event: AuditEventView): HistoryChange {
  return event.action === AUDIT_ACTION.noticeStatusChanged && event.toValue === MATCH_STATUS.handled ? HISTORY_CHANGE.handled : CHANGE_OF_ACTION[event.action];
}

/** The first moment of the range and the first moment after it. */
function bounds(range: HistoryRange): {start: Date; end: Date} {
  return {start: new Date(`${range.from}T00:00:00Z`), end: new Date(`${addDaysIso(range.to, 1)}T00:00:00Z`)};
}

/**
 * The period's summary, over everything in it (not only the page), with the app and owner filters. Counted
 * per notice on an application, from events only, so a period that is over always reads the same:
 * - handled: each notice on an app once, at its first handling in the period that was not undone in it;
 * - new critical: reported (or entered) critical in the period, at the severity it had then;
 * - median time to handle: from when it was first reported to that handling.
 */
async function historySummary(db: AppDatabase, workspaceId: string, window: {start: Date; end: Date}, filters: Filters): Promise<HistorySummary> {
  const inWindow = (column: AnyPgColumn) => and(gte(column, window.start), lt(column, window.end));
  const firsts = db.$with('firsts').as(
    db
      .selectDistinctOn([auditEvents.subjectId], {
        handledAt: sql<Date>`${auditEvents.occurredAt}`.as('handled_at'),
        seenAt: sql<Date>`${appNoticeMatches.firstSeenAt}`.as('seen_at'),
      })
      .from(auditEvents)
      .innerJoin(appNoticeMatches, and(eq(appNoticeMatches.id, auditEvents.subjectId), eq(appNoticeMatches.workspaceId, auditEvents.workspaceId)))
      .leftJoin(apps, and(eq(apps.id, auditEvents.appId), eq(apps.workspaceId, auditEvents.workspaceId)))
      .where(
        and(
          eq(auditEvents.workspaceId, workspaceId),
          isHandled,
          inWindow(auditEvents.occurredAt),
          ...appFilters(filters, auditEvents.appId),
          // An Undo of this handling within the period means it did not stay handled.
          sql`not exists (select 1 from audit_events undo where undo.workspace_id = ${auditEvents.workspaceId} and undo.subject_id = ${auditEvents.subjectId}
            and undo.action = ${AUDIT_ACTION.noticeStatusUndone} and undo.from_value = ${MATCH_STATUS.handled}
            and undo.occurred_at > ${auditEvents.occurredAt} and undo.occurred_at < ${window.end.toISOString()}::timestamptz)`,
        ),
      )
      .orderBy(auditEvents.subjectId, auditEvents.occurredAt),
  );
  const [handled] = await db
    .with(firsts)
    .select({
      count: sql<number>`count(*)::int`,
      median: sql<number | null>`percentile_cont(0.5) within group (order by extract(epoch from (${firsts.handledAt} - ${firsts.seenAt})))::float8`,
    })
    .from(firsts);
  // A source's notice carries its severity of that moment; an entered one keeps the severity the person gave it.
  const [critical] = await db
    .select({count: sql<number>`count(distinct ${auditEvents.subjectId})::int`})
    .from(auditEvents)
    .innerJoin(notices, and(eq(notices.id, auditEvents.noticeId), eq(notices.workspaceId, auditEvents.workspaceId)))
    .leftJoin(apps, and(eq(apps.id, auditEvents.appId), eq(apps.workspaceId, auditEvents.workspaceId)))
    .where(
      and(
        eq(auditEvents.workspaceId, workspaceId),
        inWindow(auditEvents.occurredAt),
        ...appFilters(filters, auditEvents.appId),
        sql`((${auditEvents.action} = ${AUDIT_ACTION.noticeOpened} and ${auditEvents.toValue} = ${NOTICE_SEVERITY.critical})
          or (${inArray(auditEvents.action, [AUDIT_ACTION.noticeEntered, AUDIT_ACTION.noticeLinked])} and ${notices.severity} = ${NOTICE_SEVERITY.critical}))`,
      ),
    );
  return {handled: handled?.count ?? 0, newCritical: critical?.count ?? 0, medianSecondsToHandle: handled?.median ?? null};
}

/** One page of the period's history, newest first, with the period's summary. */
export async function governanceHistory(db: AppDatabase, workspaceId: string, query: HistoryQuery, today = todayIso(), limit = HISTORY_PAGE_SIZE): Promise<HistoryPage> {
  const range = historyRange(query, today);
  const filters = filtersOf(query);
  const cursor = cursorOf(query.before);
  const window = bounds(range);
  const inPeriod = [
    eq(auditEvents.workspaceId, workspaceId),
    gte(auditEvents.occurredAt, window.start),
    lt(auditEvents.occurredAt, window.end),
    ...appFilters(filters, auditEvents.appId),
    changeCondition(filters.change),
    isOfRemainingRecords,
    isRegisterEvent,
  ];
  // One more than a page says whether there is a next page.
  const rows = await selectAuditEvents(db)
    .where(and(...inPeriod, beforeCursor(cursor)))
    .orderBy(desc(at), desc(id))
    .limit(limit + 1);
  const [count] = await db
    .select({total: sql<number>`count(*)::int`})
    .from(auditEvents)
    .leftJoin(apps, and(eq(apps.id, auditEvents.appId), eq(apps.workspaceId, auditEvents.workspaceId)))
    .where(and(...inPeriod));
  const entries = rows.slice(0, limit).map((row) => {
    const event = toAuditEventView(row);
    return {change: changeOf(event), event};
  });
  const last = entries.at(-1)?.event;
  const nextCursor = rows.length > limit && last ? `${last.occurredAt.toISOString()}${CURSOR_SEPARATOR}${last.id}` : null;
  return {range, summary: await historySummary(db, workspaceId, window, filters), total: count?.total ?? 0, entries, nextCursor};
}
