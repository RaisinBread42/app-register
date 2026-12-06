import {
  CALENDAR_ESCALATION_WINDOW_DAYS,
  CALENDAR_KIND,
  CALENDAR_KINDS,
  CALENDAR_RECIPIENT,
  CALENDAR_RECURRENCE,
  CALENDAR_REMINDER_KIND,
  CALENDAR_SOURCE,
  CALENDAR_STATE,
  CALENDAR_STATES,
  CIMA_TAB,
  DELIVERY_MAX_ATTEMPTS,
  DELIVERY_STATUS,
  EMAIL_PROVIDER,
  EVIDENCE_TAB_PARAM,
  UPCOMING_DAYS,
  cimaAgreementRoute,
  cimaEntityRoute,
  cimaEvidenceItemRoute,
  cimaSecurityRoute,
  type CalendarKind,
  type CalendarRecipient,
  type CalendarSource,
  type CalendarState,
  type DeliveryStatus,
} from '@/lib/constants';
import type {CimaCalendarDelivery, CimaCalendarItem} from './api-client';
import {CIMA_TAB_EMPTY} from './cima';
import {SECURITY_AREA_LABEL} from './cima-security';
import {formatDate, formatDateTime} from './register-view';

/** [102] The calendar's words. Colour means state: red overdue, amber due soon or a gap, neutral upcoming. */

export const CALENDAR_KIND_LABEL: Record<CalendarKind, string> = {
  [CALENDAR_KIND.assessment]: 'Assessment',
  [CALENDAR_KIND.vendorReview]: 'Vendor review',
  [CALENDAR_KIND.contractNotice]: 'Contract',
  [CALENDAR_KIND.testing]: 'Testing',
  [CALENDAR_KIND.boardReporting]: 'Board reporting',
  [CALENDAR_KIND.remediation]: 'Remediation',
};
export const CALENDAR_KIND_OPTIONS = CALENDAR_KINDS.map((value) => ({value, label: CALENDAR_KIND_LABEL[value]}));

export const CALENDAR_STATE_LABEL: Record<CalendarState, string> = {
  [CALENDAR_STATE.overdue]: 'Overdue',
  [CALENDAR_STATE.dueSoon]: 'Due soon',
  [CALENDAR_STATE.upcoming]: 'Upcoming',
  [CALENDAR_STATE.noDate]: 'No date',
};
export const CALENDAR_STATE_OPTIONS = CALENDAR_STATES.map((value) => ({value, label: CALENDAR_STATE_LABEL[value]}));
export const CALENDAR_STATE_TONE: Record<CalendarState, 'error' | 'warning' | 'neutral'> = {
  [CALENDAR_STATE.overdue]: 'error',
  [CALENDAR_STATE.dueSoon]: 'warning',
  [CALENDAR_STATE.upcoming]: 'neutral',
  [CALENDAR_STATE.noDate]: 'warning',
};

/** What a source's item is called when its record has no words of its own. */
const SOURCE_TITLE: Partial<Record<CalendarSource, string>> = {
  [CALENDAR_SOURCE.assessmentSchedule]: 'Annual cybersecurity self-assessment',
  [CALENDAR_SOURCE.boardPack]: 'Monthly board pack',
};

/** The item's name: the record's own words, the area of a testing task, or what the source is. */
export function calendarItemTitle(item: Pick<CimaCalendarItem, 'title' | 'area' | 'source'>): string {
  return item.title ?? (item.area ? `${SECURITY_AREA_LABEL[item.area]} evidence` : (SOURCE_TITLE[item.source] ?? ''));
}

/** "Every year", "Every month", "Every 12 months" or "Once, on its record's date". */
export function recurrenceText(item: Pick<CimaCalendarItem, 'recurrence' | 'cadenceMonths'>): string {
  if (item.recurrence === CALENDAR_RECURRENCE.annual) return 'Every year';
  if (item.recurrence === CALENDAR_RECURRENCE.monthly) return 'Every month';
  if (item.recurrence === CALENDAR_RECURRENCE.months) return `Every ${item.cadenceMonths} months`;
  return 'Once, on its record’s date';
}

/** AC3: "R2 5.3" for a cadence a verified clause sets, else "Policy". */
export function cadenceBasisText(item: Pick<CimaCalendarItem, 'clause'>): string {
  return item.clause ? `${item.clause.sourceId} ${item.clause.clauseRef}` : 'Policy';
}

/** Where the record behind an item is kept, so the calendar links to it rather than copying it. */
export function calendarItemRoute(entityId: string, item: Pick<CimaCalendarItem, 'source' | 'sourceId'>): string {
  switch (item.source) {
    case CALENDAR_SOURCE.agreement:
      return cimaAgreementRoute(entityId, item.sourceId);
    case CALENDAR_SOURCE.obligation:
      return cimaEntityRoute(entityId, CIMA_TAB.contracts);
    case CALENDAR_SOURCE.arrangement:
      return cimaEntityRoute(entityId, CIMA_TAB.providers);
    case CALENDAR_SOURCE.securityTask:
      return cimaSecurityRoute(entityId);
    case CALENDAR_SOURCE.recoveryExercise:
      return cimaEntityRoute(entityId, CIMA_TAB.continuity);
    case CALENDAR_SOURCE.finding:
      return cimaEvidenceItemRoute(entityId, EVIDENCE_TAB_PARAM.finding, item.sourceId);
    default:
      return cimaEntityRoute(entityId, CIMA_TAB.assessment);
  }
}

export const CALENDAR_DELIVERY_STATUS: Record<DeliveryStatus, {label: string; variant: 'success' | 'warning' | 'error' | 'neutral'}> = {
  [DELIVERY_STATUS.pending]: {label: 'Queued', variant: 'neutral'},
  [DELIVERY_STATUS.sending]: {label: 'Sending', variant: 'neutral'},
  [DELIVERY_STATUS.sent]: {label: 'Sent', variant: 'success'},
  [DELIVERY_STATUS.failed]: {label: 'Failed', variant: 'error'},
  [DELIVERY_STATUS.interrupted]: {label: 'Interrupted', variant: 'warning'},
  [DELIVERY_STATUS.skipped]: {label: 'Not sent', variant: 'neutral'},
};
export const RETRYABLE_DELIVERY: readonly DeliveryStatus[] = [DELIVERY_STATUS.failed, DELIVERY_STATUS.interrupted];

/** Who a reminder went to when they are not named: a recipient is named only while they hold a role on the entity. */
export const RECIPIENT_STANDING_LABEL: Record<CalendarRecipient, string> = {
  [CALENDAR_RECIPIENT.named]: 'Member with a role here',
  [CALENDAR_RECIPIENT.workspaceAdmin]: 'Workspace admin',
  [CALENDAR_RECIPIENT.noRole]: 'No longer holds a role here',
  [CALENDAR_RECIPIENT.formerMember]: 'Former member',
};

/** The Reminders panel's line: the offsets, that an email links here, and when emails go at all. */
export function remindersText(reminders: {offsetDays: readonly number[]; isDefault: boolean}): string {
  const offsets = `${reminders.offsetDays.join(', ')} days before the due date${reminders.isDefault ? ' (the default)' : ''}.`;
  return `${offsets} An email names no record: it links here. Emails go only while sending is on in Settings › Notifications, and a task more than ${CALENDAR_ESCALATION_WINDOW_DAYS} days overdue is shown here, not emailed.`;
}

/** "30 days before" or "Escalated, overdue". */
export function deliveryWhenText(delivery: Pick<CimaCalendarDelivery, 'kind' | 'offsetDays'>): string {
  return delivery.kind === CALENDAR_REMINDER_KIND.escalation ? 'Escalated, overdue' : `${delivery.offsetDays} ${delivery.offsetDays === 1 ? 'day' : 'days'} before`;
}

/** The heading's answer: how many tasks are overdue, else what is due next and when, else the tab's empty title. */
export function calendarHeadline(items: readonly CimaCalendarItem[]): string {
  const overdue = items.filter((item) => item.state === CALENDAR_STATE.overdue).length;
  if (overdue > 0) {
    return `${overdue} ${overdue === 1 ? 'task is' : 'tasks are'} overdue`;
  }
  const next = items.find((item) => item.dueOn !== null);
  return next?.dueOn ? `Next due ${formatDate(next.dueOn)}: ${calendarItemTitle(next)}` : CIMA_TAB_EMPTY[CIMA_TAB.calendar].title;
}

/** The line under the headline: how many items have no date, said as gaps, never as all clear. */
export function calendarSummary(items: readonly CimaCalendarItem[]): string {
  const gaps = items.filter((item) => item.state === CALENDAR_STATE.noDate).length;
  const dueSoon = items.filter((item) => item.state === CALENDAR_STATE.dueSoon).length;
  const parts = [`${dueSoon} due within ${UPCOMING_DAYS} days`, ...(gaps > 0 ? [`${gaps} with no date yet: a gap until its register sets one`] : [])];
  return `${parts.join(' · ')}. Each date is read from its register; reminders go to the compliance owners.`;
}

/** How a delivery went: sent (or only recorded by the test sink), why it was not sent, or its error and next try. */
export function calendarDeliveryDetail(row: CimaCalendarDelivery): string {
  if (row.status === DELIVERY_STATUS.sent && row.sentAt) {
    return row.provider === EMAIL_PROVIDER.sink ? `Taken by the test sink ${formatDateTime(row.sentAt)}: not delivered` : `Sent ${formatDateTime(row.sentAt)}`;
  }
  if (row.status === DELIVERY_STATUS.skipped) {
    return row.lastError ?? '';
  }
  const tries = `${row.attempts} ${row.attempts === 1 ? 'try' : 'tries'}`;
  const isGivenUp = row.status === DELIVERY_STATUS.failed && row.attempts >= DELIVERY_MAX_ATTEMPTS;
  const next = isGivenUp ? '; no more tries: retry by hand' : row.status === DELIVERY_STATUS.failed && row.nextAttemptAt ? `; next try ${formatDateTime(row.nextAttemptAt)}` : '';
  return row.lastError ? `${row.lastError} · ${tries}${next}` : tries;
}
