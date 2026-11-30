import {
  APP_CRITICALITY,
  APP_GROUP,
  APP_GROUPS,
  APP_HEALTH_FILTER,
  APP_LIST_SORT,
  APP_LIST_TAB,
  APP_STATE,
  CRITICALITY_FILTER_NOT_SET,
  DATE_KIND,
  FILTER_ALL,
  HEALTH_ATTENTION_BELOW,
  HEALTH_STATUS,
  NOTICE_SEVERITIES,
  type AppCriticality,
  type AppGroup,
  type AppListSort,
  type AppListTab,
  type AppState,
  type DateKind,
  type HealthStatus,
  type NoticeCategory,
  type NoticeSeverity,
} from '@/lib/constants';
import type {App, Health, MonitoringSource, Notice} from './api-client';
import {CRITICAL_SCORE} from './copy';
import {DEFAULT_INBOX_VIEW, inboxRows, SEVERITY_RANK} from './notice-inbox';
import {isDeadlineAhead, isOverdue, lastSuccessfulCheck} from './overview';
import {formatDate, healthWord, timeAgo} from './register-view';

/**
 * The applications catalog's rules (spec §4, §4.1): the filters the URL holds, each
 * app's highest active issue, and the orders that put the apps needing attention
 * first. Pure, so they are tested without a page.
 */

export type AppListView = {
  query: string;
  kind: string;
  criticality: string;
  /** An owner's person id, or all. */
  owner: string;
  health: string;
  /** Only applications with an open (new or reviewing) notice. */
  openNotices: boolean;
  /** Active applications (the catalog) or the archived ones. */
  state: AppState;
  /** [69] Only the applications in the "Need attention" group. */
  needsAttention: boolean;
  sort: AppListSort;
};

export const DEFAULT_APP_LIST_VIEW: AppListView = {
  query: '',
  kind: FILTER_ALL,
  criticality: FILTER_ALL,
  owner: FILTER_ALL,
  health: FILTER_ALL,
  openNotices: false,
  state: APP_STATE.active,
  needsAttention: false,
  sort: APP_LIST_SORT.attention,
};

/** True when any filter or the search narrows the list (the sort does not). */
export function isFiltered(view: AppListView): boolean {
  return (
    view.query.trim() !== '' ||
    view.kind !== FILTER_ALL ||
    view.criticality !== FILTER_ALL ||
    view.owner !== FILTER_ALL ||
    view.health !== FILTER_ALL ||
    view.openNotices ||
    view.needsAttention
  );
}

/**
 * What a catalog row shows of an app's most severe open notice; small, so the page sends this and not every notice.
 * [77] Its category and date give a deadline notice its "Due in 6 days" tag in place of the severity.
 */
export type IssueSummary = {matchId: string; severity: NoticeSeverity; title: string; category: NoticeCategory; dueOn: string | null};

/** Each app's most severe open notice, as the inbox orders them. Snoozed and handled ones are not active. */
export function topIssues(notices: Notice[]): Map<string, IssueSummary> {
  const issues = new Map<string, IssueSummary>();
  for (const {notice, match} of inboxRows(notices, DEFAULT_INBOX_VIEW)) {
    if (!issues.has(match.app.id)) {
      issues.set(match.app.id, {matchId: match.id, severity: notice.severity, title: notice.title, category: notice.category, dueOn: notice.dueOn});
    }
  }
  return issues;
}

export type NextDate = {date: string; kind: DateKind; isOverdue: boolean};

/**
 * The app's next date: a cancellation deadline that passed with no decision comes first,
 * however long ago ([34], spec Journey D), then the next notice deadline
 * or renewal on or after `today`. Null when there is none.
 */
export function nextDate(app: App, today: string): NextDate | null {
  if (isOverdue(app)) {
    return {date: app.noticeDeadline as string, kind: DATE_KIND.notice, isOverdue: true};
  }
  const dates: NextDate[] = [
    ...(app.noticeDeadline && isDeadlineAhead(app, today) ? [{date: app.noticeDeadline, kind: DATE_KIND.notice, isOverdue: false}] : []),
    ...(app.renewalDate && app.renewalDate >= today ? [{date: app.renewalDate, kind: DATE_KIND.renewal, isOverdue: false}] : []),
  ];
  return dates.sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;
}

/** The distinct owners of these apps, by name, for the owner filter. */
export function catalogOwners(apps: App[]): {value: string; label: string}[] {
  const owners = new Map(apps.map((app) => [app.owner.id, app.owner.name]));
  return [...owners].map(([value, label]) => ({value, label})).sort((a, b) => a.label.localeCompare(b.label));
}

/** Apps whose name contains the search text, ignoring case and surrounding spaces. */
export function filterByName(apps: App[], query: string): App[] {
  const needle = query.trim().toLowerCase();
  return needle ? apps.filter((app) => app.name.toLowerCase().includes(needle)) : apps;
}

/**
 * [69] Which group an app sits in: it needs attention with an open notice, a notice deadline passed with no decision,
 * a score that is low or rests on out-of-date data, or a check that failed ([23]: monitored, but broken); it looks good
 * when checked and healthy; otherwise nothing has checked it yet (unknown is never healthy).
 */
export function appGroup(app: App, issues: Map<string, IssueSummary>): AppGroup {
  if (issues.has(app.id) || isOverdue(app) || app.health.hasFailedCheck || matchesHealth(app, APP_HEALTH_FILTER.attention)) {
    return APP_GROUP.attention;
  }
  return app.health.score === null ? APP_GROUP.notMonitored : APP_GROUP.good;
}

/** [69] The default order groups the list (Need attention, Looking good, Not monitored); any other sort is one flat list. */
export function isGrouped(view: AppListView): boolean {
  return view.state === APP_STATE.active && view.sort === APP_LIST_SORT.attention;
}

/** [69] The view switch's tab for a view: Archived, Needs attention, Not monitored (the health filter), or All. */
export function appListTab(view: AppListView): AppListTab {
  if (view.state === APP_STATE.archived) return APP_LIST_TAB.archived;
  if (view.needsAttention) return APP_LIST_TAB.attention;
  return view.health === APP_HEALTH_FILTER.notMonitored ? APP_LIST_TAB.notMonitored : APP_LIST_TAB.all;
}

/** [69] The view a tab asks for, keeping the search, the other filters and the sort. */
export function viewForTab(tab: AppListTab): Partial<AppListView> {
  switch (tab) {
    case APP_LIST_TAB.archived:
      return {state: APP_STATE.archived, needsAttention: false};
    case APP_LIST_TAB.attention:
      return {state: APP_STATE.active, needsAttention: true, health: FILTER_ALL};
    case APP_LIST_TAB.notMonitored:
      return {state: APP_STATE.active, needsAttention: false, health: APP_HEALTH_FILTER.notMonitored};
    default:
      return {state: APP_STATE.active, needsAttention: false, health: FILTER_ALL};
  }
}

/** [69] The count beside each tab, over every active (or archived) application, before the search and filters. */
export function appListTabCounts(apps: App[], archivedCount: number, issues: Map<string, IssueSummary>): Record<AppListTab, number> {
  return {
    [APP_LIST_TAB.attention]: apps.filter((app) => appGroup(app, issues) === APP_GROUP.attention).length,
    [APP_LIST_TAB.all]: apps.length,
    [APP_LIST_TAB.notMonitored]: apps.filter((app) => matchesHealth(app, APP_HEALTH_FILTER.notMonitored)).length,
    [APP_LIST_TAB.archived]: archivedCount,
  };
}

/** The list as the view asks: search, filters, then the chosen order (grouped first when the view is grouped). */
export function applyAppListView(apps: App[], view: AppListView, issues: Map<string, IssueSummary>, today: string): App[] {
  const shown = filterByName(apps, view.query).filter(
    (app) =>
      (view.kind === FILTER_ALL || app.kind === view.kind) &&
      (view.criticality === FILTER_ALL || (app.criticality ?? CRITICALITY_FILTER_NOT_SET) === view.criticality) &&
      (view.owner === FILTER_ALL || app.owner.id === view.owner) &&
      matchesHealth(app, view.health) &&
      (!view.openNotices || issues.has(app.id)) &&
      (!view.needsAttention || appGroup(app, issues) === APP_GROUP.attention),
  );
  const order = comparator(view.sort, issues, today);
  if (!isGrouped(view)) {
    return shown.sort(order);
  }
  const groupRank = (app: App) => APP_GROUPS.indexOf(appGroup(app, issues));
  return shown.sort((a, b) => groupRank(a) - groupRank(b) || order(a, b));
}

function comparator(sort: AppListSort, issues: Map<string, IssueSummary>, today: string): (a: App, b: App) => number {
  const byName = (a: App, b: App) => a.name.localeCompare(b.name);
  switch (sort) {
    case APP_LIST_SORT.name:
      return byName;
    case APP_LIST_SORT.health:
      return (a, b) => byScore(a, b) || byName(a, b);
    case APP_LIST_SORT.deadline:
      return (a, b) => byDate(nextDate(a, today), nextDate(b, today)) || byName(a, b);
    default:
      return (a, b) => issueRank(a, issues) - issueRank(b, issues) || criticalityRank(a) - criticalityRank(b) || attentionScore(a) - attentionScore(b) || byName(a, b);
  }
}

const NO_ISSUE_RANK = NOTICE_SEVERITIES.length;
const issueRank = (app: App, issues: Map<string, IssueSummary>) => {
  const issue = issues.get(app.id);
  return issue ? SEVERITY_RANK[issue.severity] : NO_ISSUE_RANK;
};

const CRITICALITY_RANK: Record<AppCriticality, number> = {
  [APP_CRITICALITY.critical]: 0,
  [APP_CRITICALITY.high]: 1,
  [APP_CRITICALITY.medium]: 2,
  [APP_CRITICALITY.low]: 3,
};
/** Criticality not set yet is taken as medium: unknown is not the least important. */
const criticalityRank = (app: App) => CRITICALITY_RANK[app.criticality ?? APP_CRITICALITY.medium];

/** For the attention order, an app nothing has checked yet sits just below the healthy line: unknown is not healthy. */
const attentionScore = (app: App) => app.health.score ?? HEALTH_ATTENTION_BELOW - 1;

/** Lowest score first; apps with no score last. */
function byScore(a: App, b: App): number {
  const [left, right] = [a.health.score, b.health.score];
  if (left === right) return 0;
  if (left === null) return 1;
  if (right === null) return -1;
  return left - right;
}

/** Soonest first; apps with nothing ahead last. */
function byDate(a: NextDate | null, b: NextDate | null): number {
  if (a?.date === b?.date) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return a.date.localeCompare(b.date);
}

/**
 * [77] How a row's score reads: healthy (plain, beside a small "Healthy" badge) only when it is 95 or more and current;
 * critical in red; any other score, a stale one included, in amber; no score (na) as a grey badge with its word.
 */
export function scoreState(health: Health): HealthStatus {
  if (health.score === null) return HEALTH_STATUS.na;
  if (health.status === HEALTH_STATUS.critical) return HEALTH_STATUS.critical;
  return health.status === HEALTH_STATUS.ok && !health.staleSince ? HEALTH_STATUS.ok : HEALTH_STATUS.attention;
}

/** [77] The word beside a row's score: "Critical" for a critical score (as the mockup's "48 Critical"), otherwise healthWord. */
export function rowHealthWord(health: Health): string {
  if (scoreState(health) !== HEALTH_STATUS.critical) return healthWord(health);
  return health.staleSince ? `${CRITICAL_SCORE}, stale since ${formatDate(health.staleSince)}` : CRITICAL_SCORE;
}

/** [77] The header's count of the Needs attention view, in words: "1 needs attention", "4 need attention", or none. */
export function attentionPhrase(count: number): string {
  if (count === 0) return 'nothing needs attention';
  return `${count} ${count === 1 ? 'needs' : 'need'} attention`;
}

/** [77] The header's freshness: "checked 4 min ago" (the latest any source answered), or why there is no such time. */
export function checkedPhrase(sources: MonitoringSource[] | null, now: Date): string {
  if (sources === null) return 'last check unknown';
  const last = lastSuccessfulCheck(sources);
  return last ? `checked ${timeAgo(last, now)}` : 'not checked yet';
}

/** Needs attention is a score below 95 or a stale one, healthy 95 or more and current; not monitored is no score. */
/** Whether an app is in a health filter; the Governance Board counts with this too, so its figures match the list. */
export function matchesHealth(app: App, filter: string): boolean {
  const {score} = app.health;
  switch (filter) {
    case APP_HEALTH_FILTER.attention:
      // A stale score is not trusted as healthy, so it needs attention.
      return score !== null && (score < HEALTH_ATTENTION_BELOW || app.health.status === HEALTH_STATUS.stale);
    case APP_HEALTH_FILTER.critical:
      return score !== null && app.health.status === HEALTH_STATUS.critical;
    case APP_HEALTH_FILTER.stale:
      return score !== null && app.health.staleSince !== null;
    case APP_HEALTH_FILTER.healthy:
      return score !== null && score >= HEALTH_ATTENTION_BELOW && app.health.status !== HEALTH_STATUS.stale;
    case APP_HEALTH_FILTER.notMonitored:
      return score === null;
    default:
      return true;
  }
}
