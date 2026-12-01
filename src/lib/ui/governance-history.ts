import {
  APP_TAB,
  AUDIT_ACTION,
  DEFAULT_HISTORY_PERIOD,
  FILTER_ALL,
  HISTORY_CHANGE,
  HISTORY_CHANGES,
  HISTORY_PERIOD,
  HISTORY_PERIODS,
  ROUTES,
  SETTINGS_SECTION,
  UI_QUERY,
  appTabRoute,
  settingsRoute,
  type AuditAction,
  type HistoryChange,
  type HistoryPeriod,
  type SettingsSection,
} from '@/lib/constants';
import {activityDetail, activitySummary} from './activity';
import type {HistoryApiQuery, HistoryEntry, HistoryPage} from './api-client';
import {textParam, type SearchParams} from './list-filters';
import {formatDate} from './register-view';

/** [50] Governance › History in the UI: the view in the URL, and the words and links of each change. */

export type HistoryView = {
  period: HistoryPeriod;
  from: string;
  to: string;
  app: string;
  owner: string;
  change: HistoryChange | typeof FILTER_ALL;
  /** The page to start from: a cursor from the previous page, or empty for the newest. */
  before: string;
};

export const DEFAULT_HISTORY_VIEW: HistoryView = {period: DEFAULT_HISTORY_PERIOD, from: '', to: '', app: FILTER_ALL, owner: FILTER_ALL, change: FILTER_ALL, before: ''};

export const HISTORY_PERIOD_LABEL: Record<HistoryPeriod, string> = {
  [HISTORY_PERIOD.last7]: 'Last 7 days',
  [HISTORY_PERIOD.last30]: 'Last 30 days',
  [HISTORY_PERIOD.last90]: 'Last 90 days',
  [HISTORY_PERIOD.custom]: 'Custom range',
};

export const HISTORY_CHANGE_LABEL: Record<HistoryChange, string> = {
  [HISTORY_CHANGE.opened]: 'Notice opened',
  [HISTORY_CHANGE.resolved]: 'Resolved upstream',
  [HISTORY_CHANGE.handled]: 'Handled',
  [HISTORY_CHANGE.status]: 'Status changed',
  [HISTORY_CHANGE.assigned]: 'Assigned',
  [HISTORY_CHANGE.score]: 'Score changed',
  [HISTORY_CHANGE.decision]: 'Deadline decision',
  [HISTORY_CHANGE.archive]: 'Archived or unarchived',
  [HISTORY_CHANGE.owner]: 'Ownership changed',
  [HISTORY_CHANGE.reminder]: 'Deadline reminder',
  [HISTORY_CHANGE.workspace]: 'Settings and users',
  [HISTORY_CHANGE.relationship]: 'Relationship changed',
  [HISTORY_CHANGE.access]: 'Access changed',
};

const oneOf = <T extends string>(allowed: readonly T[], value: string): T | undefined => (allowed.includes(value as T) ? (value as T) : undefined);

/** The history view a URL describes; unknown values fall back to the defaults. */
export function historyViewFrom(params: SearchParams): HistoryView {
  return {
    period: oneOf(HISTORY_PERIODS, textParam(params, UI_QUERY.period)) ?? DEFAULT_HISTORY_VIEW.period,
    from: textParam(params, UI_QUERY.from),
    to: textParam(params, UI_QUERY.to),
    app: textParam(params, UI_QUERY.app) || FILTER_ALL,
    owner: textParam(params, UI_QUERY.owner) || FILTER_ALL,
    change: oneOf(HISTORY_CHANGES, textParam(params, UI_QUERY.change)) ?? FILTER_ALL,
    before: textParam(params, UI_QUERY.before),
  };
}

/** The page's address for a view, leaving out defaults so the plain page stays `/governance/history`. */
export function historyPageHref(view: HistoryView): string {
  const query = new URLSearchParams();
  const entries: [string, string, string][] = [
    [UI_QUERY.period, view.period, DEFAULT_HISTORY_VIEW.period],
    [UI_QUERY.from, view.period === HISTORY_PERIOD.custom ? view.from : '', ''],
    [UI_QUERY.to, view.period === HISTORY_PERIOD.custom ? view.to : '', ''],
    [UI_QUERY.app, view.app, FILTER_ALL],
    [UI_QUERY.owner, view.owner, FILTER_ALL],
    [UI_QUERY.change, view.change, FILTER_ALL],
    [UI_QUERY.before, view.before, ''],
  ];
  for (const [name, value, fallback] of entries) {
    if (value && value !== fallback) query.set(name, value);
  }
  const text = query.toString();
  return text ? `${ROUTES.governanceHistory}?${text}` : ROUTES.governanceHistory;
}

/** The same view as the API's query. */
export function historyApiQuery(view: HistoryView): HistoryApiQuery {
  const all = (value: string) => (value === FILTER_ALL ? undefined : value);
  const isCustom = view.period === HISTORY_PERIOD.custom;
  return {
    period: view.period,
    from: isCustom ? view.from : undefined,
    to: isCustom ? view.to : undefined,
    appId: all(view.app),
    ownerId: all(view.owner),
    change: all(view.change),
    before: view.before || undefined,
  };
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** "6 days", "1 day", or "under a day". */
export function durationWords(seconds: number): string {
  const days = Math.round(seconds / 86_400);
  return seconds < 86_400 ? 'under a day' : plural(days, 'day', 'days');
}

/** The period in words, then what it amounted to: "Handled 12 notices; 4 new critical; median time to handle 6 days." */
export function historySummaryText({range, summary}: Pick<HistoryPage, 'range' | 'summary'>): string {
  const handled = summary.handled === 0 ? 'Nothing handled' : `Handled ${plural(summary.handled, 'notice', 'notices')}`;
  const critical = `${summary.newCritical} new critical`;
  const median = summary.medianSecondsToHandle === null ? null : `median time to handle ${durationWords(summary.medianSecondsToHandle)}`;
  return `${formatDate(range.from)} to ${formatDate(range.to)}: ${[handled, critical, median].filter(Boolean).join('; ')}.`;
}

/** What happened, in words: who did what to which notice or app (a notice opened keeps its source, severity and reason). */
export function historyLine(entry: HistoryEntry): string {
  return activitySummary(entry.event);
}

/** What kind of change, who made it, and when (with a handling's evidence or a snooze's reason). */
export function historyDetail(entry: HistoryEntry): string {
  return [HISTORY_CHANGE_LABEL[entry.change], `by ${entry.event.actor}`, activityDetail(entry.event)].join(' · ');
}

/** Where a workspace change is managed. */
const SETTINGS_OF_ACTION: Partial<Record<AuditAction, SettingsSection>> = {
  [AUDIT_ACTION.scoringChanged]: SETTINGS_SECTION.scoring,
  [AUDIT_ACTION.noticeSummariesChanged]: SETTINGS_SECTION.scoring,
  [AUDIT_ACTION.notificationsChanged]: SETTINGS_SECTION.notifications,
  [AUDIT_ACTION.alertsDryRun]: SETTINGS_SECTION.notifications,
  [AUDIT_ACTION.userAdded]: SETTINGS_SECTION.users,
  [AUDIT_ACTION.userRoleChanged]: SETTINGS_SECTION.users,
  [AUDIT_ACTION.userRemoved]: SETTINGS_SECTION.users,
  [AUDIT_ACTION.agentApproved]: SETTINGS_SECTION.agents,
  [AUDIT_ACTION.agentRevoked]: SETTINGS_SECTION.agents,
  [AUDIT_ACTION.agentChanged]: SETTINGS_SECTION.agents,
};

/**
 * The app's Activity tab, which always has the change (archived apps too, and notices the inbox no longer
 * lists); for a workspace change, the Settings section where it is managed.
 */
export function historyEntryHref({event}: HistoryEntry): string {
  if (event.appId) {
    return appTabRoute(event.appId, APP_TAB.activity);
  }
  const section = SETTINGS_OF_ACTION[event.action];
  return section ? settingsRoute(section) : ROUTES.governance;
}
