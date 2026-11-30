import {
  COMING_UP_SOON_DAYS,
  COMING_UP_TONE,
  DATE_KIND,
  MATCH_STATUS,
  MONITORING_SOURCE_STATUS,
  NOTICE_SEVERITY,
  OVERVIEW_DATES_DAYS,
  OVERVIEW_DEADLINE_DAYS,
  OVERVIEW_QUEUE_LIMIT,
  type ComingUpTone,
  type DateKind,
} from '@/lib/constants';
import {daysBetween} from '@/lib/contract-dates';
import {addDaysIso} from '@/lib/notice-alerts';
import type {App, MonitoringSource, Notice} from './api-client';
import {hasEverAnswered, staleSources} from './freshness';
import {DEFAULT_INBOX_VIEW, INBOX_STATUS, inboxRows, type InboxRow} from './notice-inbox';
import {formatDateTime} from './register-view';

/**
 * The Overview's rules (spec §4.1, Journey A): what needs attention first, in a few
 * numbers and a short queue, then dates and the portfolio. Pure, so they are tested
 * without a page. Nothing unhandled drops out silently: snoozed notices and passed
 * notice deadlines are counted and shown.
 */

export type KeyNumbers = {
  /** Open notices (new or in review). */
  needAttention: number;
  critical: number;
  inReview: number;
  /** Counted apart from the open ones, never hidden. */
  snoozed: number;
  deadlinesSoon: number;
  /** Cancellation deadlines that passed with no decision recorded ([34]): they stay until someone decides. */
  overdue: number;
  /** Sources whose last check failed or is older than the freshness window. */
  staleSources: number;
};

export function keyNumbers(notices: Notice[], apps: App[], sources: MonitoringSource[], today: string, now = new Date(`${today}T12:00:00Z`)): KeyNumbers {
  const open = inboxRows(notices, DEFAULT_INBOX_VIEW);
  const until = addDaysIso(today, OVERVIEW_DEADLINE_DAYS);
  return {
    needAttention: open.length,
    critical: open.filter((row) => row.notice.severity === NOTICE_SEVERITY.critical).length,
    inReview: open.filter((row) => row.match.status === MATCH_STATUS.reviewing).length,
    snoozed: inboxRows(notices, {...DEFAULT_INBOX_VIEW, status: INBOX_STATUS.snoozed}).length,
    // Still open in its own time zone, within 30 days, and not decided yet: the ones to decide before they pass.
    deadlinesSoon: apps.filter((app) => isDeadlineAhead(app, today) && app.noticeDeadline! <= until && !app.contract?.decision).length,
    overdue: apps.filter(isOverdue).length,
    staleSources: staleSources(sources, now).length,
  };
}

/** [34] A cancellation deadline that passed (in the contract's time zone) with no decision recorded: it stays in view until someone decides. */
export function isOverdue(app: Pick<App, 'contract'>): boolean {
  return app.contract?.isOverdue === true;
}

/**
 * [34] A notice deadline whose day is not over yet in the contract's own time zone
 * (on its last day west of UTC it is already tomorrow in UTC, yet still ahead).
 */
export function isDeadlineAhead(app: Pick<App, 'contract' | 'noticeDeadline'>, today: string): boolean {
  if (!app.noticeDeadline) {
    return false;
  }
  return app.contract ? !app.contract.isDeadlinePassed : app.noticeDeadline >= today;
}

/** The most urgent open notices, as the inbox orders them. Snoozed and handled ones are counted elsewhere, never hidden silently. */
export function urgentQueue(notices: Notice[], limit = OVERVIEW_QUEUE_LIMIT): InboxRow[] {
  return inboxRows(notices, DEFAULT_INBOX_VIEW).slice(0, limit);
}

export type DateRowData = {appId: string; title: string; date: string; kind: DateKind; isOverdue: boolean; isDecided: boolean};

/**
 * [68] How a coming date reads on the Overview: a notice deadline passed with no decision is the loudest; one within
 * COMING_UP_SOON_DAYS is flagged; later ones, and deadlines already decided, are quiet text.
 */
export function comingUpTag(row: DateRowData, today: string): {label: string; tone: ComingUpTone} {
  if (row.isOverdue) {
    return {label: 'Passed with no decision', tone: COMING_UP_TONE.passed};
  }
  // A deadline still ahead in its own time zone can be a day behind today's UTC date ([34] isDeadlineAhead): its last day.
  const days = Math.max(0, daysBetween(today, row.date));
  const when = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`;
  if (row.isDecided) {
    return {label: `${when} · decided`, tone: COMING_UP_TONE.later};
  }
  return {label: when, tone: days <= COMING_UP_SOON_DAYS ? COMING_UP_TONE.soon : COMING_UP_TONE.later};
}

/**
 * [68] The hero's words when no notice is open. It is calm only when nothing else is owed: a notice deadline that
 * passed with no decision is the loudest state (brand.md), and a register no source has answered may still hide notices.
 */
export function calmHeading(numbers: Pick<KeyNumbers, 'overdue' | 'staleSources'>, sources: MonitoringSource[] | null): {title: string; detail: string} {
  if (numbers.overdue) {
    const deadlines = numbers.overdue === 1 ? '1 notice deadline' : `${numbers.overdue} notice deadlines`;
    return {title: `Nothing open, but ${deadlines} passed with no decision`, detail: 'Record a decision on the application’s page; until then it stays in Coming up.'};
  }
  if (sources !== null && !hasEverAnswered(sources)) {
    return {title: 'Nothing open yet, but nothing has been checked', detail: 'No source has answered yet, so there may be notices still to find.'};
  }
  if (numbers.staleSources || sources === null) {
    return {title: 'Nothing open, but some data is out of date', detail: ''};
  }
  return {title: 'Nothing needs attention', detail: ''};
}

/** Notice deadlines passed with no decision (first), then notice deadlines and renewals in the next 90 days, soonest first. */
export function upcomingDates(apps: App[], today: string, days = OVERVIEW_DATES_DAYS): DateRowData[] {
  const until = addDaysIso(today, days);
  const rows: DateRowData[] = apps.flatMap((app) => [
    ...(app.noticeDeadline && (isOverdue(app) || (isDeadlineAhead(app, today) && app.noticeDeadline <= until))
      ? [{appId: app.id, title: `${app.name} notice deadline`, date: app.noticeDeadline, kind: DATE_KIND.notice, isOverdue: isOverdue(app), isDecided: Boolean(app.contract?.decision)}]
      : []),
    ...(app.renewalDate && app.renewalDate >= today && app.renewalDate <= until
      ? [{appId: app.id, title: `${app.name} renewal`, date: app.renewalDate, kind: DATE_KIND.renewal, isOverdue: false, isDecided: false}]
      : []),
  ]);
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}

export type PortfolioSummary = {total: number; monitored: number; notMonitored: number; withOpenNotices: number};

/** Monitored means something has been checked (a health score exists); the rest are named, not hidden or called healthy. */
export function portfolioSummary(apps: App[], notices: Notice[]): PortfolioSummary {
  const withOpen = new Set(inboxRows(notices, DEFAULT_INBOX_VIEW).map((row) => row.match.app.id));
  const monitored = apps.filter((app) => app.health.score !== null).length;
  return {total: apps.length, monitored, notMonitored: apps.length - monitored, withOpenNotices: withOpen.size};
}

/** The portfolio line under the totals. An app with no score may have nothing recorded, or not be checked yet. */
export function portfolioNote(summary: PortfolioSummary): string {
  return summary.notMonitored
    ? `${summary.monitored} have a health score. ${summary.notMonitored} have none yet (nothing recorded to check, or not checked yet), so they are not counted as healthy.`
    : `All ${summary.monitored} have a health score.`;
}

/** The latest time any source answered, or null when none has yet; known even while every source is failing now. */
export function lastSuccessfulCheck(sources: MonitoringSource[]): string | null {
  const times = sources.flatMap((source) => source.lastRefreshedAt ?? []);
  return times.length ? times.sort().at(-1)! : null;
}

/** The header line: when data was last good, or why there is no such time. */
export function checkStatusLine(sources: MonitoringSource[] | null): string {
  if (sources === null) {
    return 'Could not read the monitoring sources just now.';
  }
  const last = lastSuccessfulCheck(sources);
  if (last) {
    return `Last successful check: ${formatDateTime(last)}`;
  }
  return sources.some((source) => source.status === MONITORING_SOURCE_STATUS.unavailable)
    ? 'No source answered on the last check.'
    : 'No source has been checked yet.';
}
