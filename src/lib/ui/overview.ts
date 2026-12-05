import {
  APP_GROUP,
  COMING_UP_SOON_DAYS,
  COMING_UP_TONE,
  DATE_KIND,
  MATCH_STATUS,
  MONITORING_SOURCE_STATUS,
  MS_PER_HOUR,
  NOTICE_SEVERITY,
  OVERVIEW_DATES_DAYS,
  OVERVIEW_HANDLED_DAYS,
  SOURCE_FRESH_HOURS,
  type ComingUpTone,
  type DateKind,
} from '@/lib/constants';
import {daysBetween} from '@/lib/contract-dates';
import {addDaysIso} from '@/lib/notice-alerts';
import type {App, MonitoringSource, Notice} from './api-client';
import {appGroup, topIssues} from './catalog';
import {hasEverAnswered, staleSources} from './freshness';
import {DEFAULT_INBOX_VIEW, deadlineTag, INBOX_STATUS, inboxRows, type InboxRow} from './notice-inbox';
import {formatDate, formatDateTime, timeAgo} from './register-view';

/**
 * The Overview's rules (spec §4.1, Journey A): what needs you today first, as a count and a short queue, then dates
 * and the portfolio. Pure, so they are tested without a page. Nothing unhandled drops out silently: snoozed notices
 * and passed notice deadlines are counted and shown.
 */

export type KeyNumbers = {
  /** Open notices (new or in review), urgent or not. */
  open: number;
  /** Counted apart from the open ones, never hidden. */
  snoozed: number;
  /** [77] Marked handled in the last OVERVIEW_HANDLED_DAYS days, for "N handled this week". */
  handledThisWeek: number;
  /** Cancellation deadlines that passed with no decision recorded ([34]): they stay until someone decides. */
  overdue: number;
  /** Sources whose last check failed or is older than the freshness window. */
  staleSources: number;
};

export function keyNumbers(notices: Notice[], apps: App[], sources: MonitoringSource[], today: string, now = new Date(`${today}T12:00:00Z`)): KeyNumbers {
  const weekStart = addDaysIso(today, 1 - OVERVIEW_HANDLED_DAYS);
  return {
    open: inboxRows(notices, DEFAULT_INBOX_VIEW, today).length,
    snoozed: inboxRows(notices, {...DEFAULT_INBOX_VIEW, status: INBOX_STATUS.snoozed}, today).length,
    handledThisWeek: inboxRows(notices, {...DEFAULT_INBOX_VIEW, status: INBOX_STATUS.handled}, today).filter(
      (row) => (row.match.statusChangedAt ?? '').slice(0, 10) >= weekStart,
    ).length,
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

/** [77] The hero's left panel is in the error colours when something in the queue is critical or a deadline in it has passed. */
export function isHeroLoud(queue: InboxRow[], today: string): boolean {
  return queue.some((row) => row.notice.severity === NOTICE_SEVERITY.critical || deadlineTag(row.notice, today)?.tone === COMING_UP_TONE.passed);
}

/**
 * [77] The quiet line at the foot of the hero: the queue's order, how many of it are in review (so acting on an item
 * shows on return, Journey A), and how many notices were handled this week.
 */
export function heroFoot(queue: InboxRow[], handledThisWeek: number): string {
  const inReview = queue.filter((row) => row.match.status === MATCH_STATUS.reviewing).length;
  return ['Most severe first.', inReview ? `${inReview} in review.` : '', `${handledThisWeek} handled this week.`].filter(Boolean).join(' ');
}

export type DateRowData = {appId: string; appName: string; date: string; kind: DateKind; isOverdue: boolean; isDecided: boolean; isAutoRenew: boolean};

/**
 * [68] How a coming date reads on the Overview: a notice deadline passed with no decision is the loudest; one within
 * COMING_UP_SOON_DAYS is flagged; later ones, and deadlines already decided, are quiet text ([77] "in 6 days").
 */
export function comingUpTag(row: DateRowData, today: string): {label: string; tone: ComingUpTone} {
  if (row.isOverdue) {
    return {label: 'Passed with no decision', tone: COMING_UP_TONE.passed};
  }
  // A deadline still ahead in its own time zone can be a day behind today's UTC date ([34] isDeadlineAhead): its last day.
  const days = Math.max(0, daysBetween(today, row.date));
  const when = days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`;
  if (row.isDecided) {
    return {label: `${when} · decided`, tone: COMING_UP_TONE.later};
  }
  return {label: when, tone: days <= COMING_UP_SOON_DAYS ? COMING_UP_TONE.soon : COMING_UP_TONE.later};
}

/**
 * [68] The hero's words when nothing needs you today. It is calm only when nothing else is owed: a notice deadline
 * that passed with no decision is the loudest state (brand.md), and a register no source has answered, or whose
 * sources are out of date or could not be read, may still hide notices.
 */
export function calmHeading(numbers: Pick<KeyNumbers, 'open' | 'overdue' | 'staleSources'>, sources: MonitoringSource[] | null): {title: string; detail: string} {
  if (numbers.overdue) {
    const deadlines = numbers.overdue === 1 ? '1 notice deadline' : `${numbers.overdue} notice deadlines`;
    return {title: `${deadlines} passed with no decision`, detail: 'Record a decision on the application’s Licences tab; until then it stays in Coming up.'};
  }
  if (sources !== null && !hasEverAnswered(sources)) {
    return {
      title: numbers.open ? 'Nothing needs you today, but nothing has been checked' : 'Nothing open yet, but nothing has been checked',
      detail: 'No source has answered yet, so there may be notices still to find.',
    };
  }
  if (numbers.staleSources || sources === null) {
    return {title: 'Nothing needs you today, but some data is out of date', detail: ''};
  }
  return {title: 'Nothing needs you today', detail: ''};
}

/** Notice deadlines passed with no decision (first), then notice deadlines and renewals in the next 30 days, soonest first. */
export function upcomingDates(apps: App[], today: string, days = OVERVIEW_DATES_DAYS): DateRowData[] {
  const until = addDaysIso(today, days);
  const rows: DateRowData[] = apps.flatMap((app) => {
    const base = {appId: app.id, appName: app.name, isAutoRenew: app.contract?.isAutoRenew === true};
    return [
      ...(app.noticeDeadline && (isOverdue(app) || (isDeadlineAhead(app, today) && app.noticeDeadline <= until))
        ? [{...base, date: app.noticeDeadline, kind: DATE_KIND.notice, isOverdue: isOverdue(app), isDecided: Boolean(app.contract?.decision)}]
        : []),
      ...(app.renewalDate && app.renewalDate >= today && app.renewalDate <= until ? [{...base, date: app.renewalDate, kind: DATE_KIND.renewal, isOverdue: false, isDecided: false}] : []),
    ];
  });
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.appName.localeCompare(b.appName) || a.kind.localeCompare(b.kind));
}

/** What a coming date is, in words: "notice deadline", "renewal, auto-renews" or "renewal". */
export function dateKindWords(row: DateRowData): string {
  return row.kind === DATE_KIND.notice ? 'notice deadline' : row.isAutoRenew ? 'renewal, auto-renews' : 'renewal';
}

const SHORT_DATE = new Intl.DateTimeFormat('en-GB', {day: 'numeric', month: 'short', timeZone: 'UTC'});

/** [77] "14 Dec", as Coming up shows a date; a passed date from another year keeps its year. */
export function shortDate(iso: string, today: string): string {
  const isOtherYear = iso < today && iso.slice(0, 4) !== today.slice(0, 4);
  return isOtherYear ? formatDate(iso) : SHORT_DATE.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));
}

export type PortfolioSummary = {total: number; healthy: number; attention: number; notMonitored: number};

/**
 * [77] The portfolio in the Applications list's own groups ([69] appGroup), so the two pages agree: healthy when
 * checked and fine, need attention, and not monitored (nothing has checked it, so it is never counted healthy).
 */
export function portfolioSummary(apps: App[], notices: Notice[]): PortfolioSummary {
  const issues = topIssues(notices);
  const count = (group: string) => apps.filter((app) => appGroup(app, issues) === group).length;
  return {total: apps.length, healthy: count(APP_GROUP.good), attention: count(APP_GROUP.attention), notMonitored: count(APP_GROUP.notMonitored)};
}

/** "A, B and C". */
const listWords = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : (words[0] ?? ''));

/**
 * [77] The portfolio's footnote about sources: the ones in use that answered within the freshness window, and how
 * recently ("OSV.dev and endoflife.date checked in the last hour"). Null when none has.
 */
export function freshSourcesNote(sources: MonitoringSource[] | null, now: Date): string | null {
  const oldest = now.getTime() - SOURCE_FRESH_HOURS * MS_PER_HOUR;
  const fresh = (sources ?? []).filter(
    (source) => source.appNames.length > 0 && source.status === MONITORING_SOURCE_STATUS.reachable && source.lastRefreshedAt && Date.parse(source.lastRefreshedAt) >= oldest,
  );
  if (!fresh.length) {
    return null;
  }
  const hours = Math.max(1, Math.ceil((now.getTime() - Math.min(...fresh.map((source) => Date.parse(source.lastRefreshedAt!)))) / MS_PER_HOUR));
  return `${listWords(fresh.map((source) => source.name))} checked in the last ${hours === 1 ? 'hour' : `${hours} hours`}`;
}

/** The latest time any source answered, or null when none has yet; known even while every source is failing now. */
export function lastSuccessfulCheck(sources: MonitoringSource[]): string | null {
  const times = sources.flatMap((source) => source.lastRefreshedAt ?? []);
  return times.length ? times.sort().at(-1)! : null;
}

/** The words when no source has answered: none answered on its last check, or none was ever asked. */
const noAnswerWords = (sources: MonitoringSource[]) =>
  sources.some((source) => source.status === MONITORING_SOURCE_STATUS.unavailable) ? 'No source answered on the last check.' : 'No source has been checked yet.';

/** The header line: when data was last good, or why there is no such time (the Governance board). */
export function checkStatusLine(sources: MonitoringSource[] | null): string {
  if (sources === null) {
    return 'Could not read the monitoring sources just now.';
  }
  const last = lastSuccessfulCheck(sources);
  return last ? `Last successful check: ${formatDateTime(last)}` : noAnswerWords(sources);
}

/** [77] The Overview's freshness line, in parts: when a source last answered, then the state of the sources in use. */
export type FreshnessLine = {checked: string | null; state: string | null; isOutOfDate: boolean};

/**
 * [77] "Checked 4 min ago · all 3 sources up to date"; when sources are out of date, not checked yet or could not be
 * read, the state says so instead (and the page links it to Settings › Sources). Sources nothing uses are not counted.
 */
export function freshnessLine(sources: MonitoringSource[] | null, now: Date): FreshnessLine {
  if (sources === null) {
    return {checked: null, state: 'Could not read the sources just now', isOutOfDate: true};
  }
  const inUse = sources.filter((source) => source.appNames.length > 0);
  const last = lastSuccessfulCheck(sources);
  if (!last) {
    return {checked: null, state: noAnswerWords(sources).slice(0, -1), isOutOfDate: inUse.length > 0};
  }
  const checked = `Checked ${timeAgo(last, now)}`;
  if (!inUse.length) {
    return {checked, state: null, isOutOfDate: false};
  }
  const stale = staleSources(sources, now).length;
  const unchecked = inUse.filter((source) => source.status === MONITORING_SOURCE_STATUS.configured).length;
  const of = `of ${inUse.length} ${inUse.length === 1 ? 'source' : 'sources'}`;
  if (stale) {
    return {checked, state: `${stale} ${of} out of date`, isOutOfDate: true};
  }
  if (unchecked) {
    return {checked, state: `${unchecked} ${of} not checked yet`, isOutOfDate: true};
  }
  return {checked, state: inUse.length === 1 ? '1 source up to date' : `all ${inUse.length} sources up to date`, isOutOfDate: false};
}
