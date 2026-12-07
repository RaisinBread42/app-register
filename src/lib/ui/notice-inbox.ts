import {
  FILTER_ALL,
  HANDLED_RECENTLY_DAYS,
  MATCH_STATUS,
  NOTICE_CATEGORIES,
  NOTICE_CATEGORY,
  NOTICE_SEVERITIES,
  NOTICE_SEVERITY,
  NOTICE_URGENCIES,
  NOTICE_URGENCY,
  COMING_UP_SOON_DAYS,
  COMING_UP_TONE,
  OPEN_MATCH_STATUSES,
  UI_QUERY,
  type NoticeCategory,
  type NoticeSeverity,
  type NoticeUrgency,
  type ComingUpTone,
} from '@/lib/constants';
import {daysBetween} from '@/lib/contract-dates';
import {addDaysIso, todayIso} from '@/lib/notice-alerts';
import type {Advisory, Dependency, Notice, NoticeMatch} from './api-client';
import {NOTICE_CATEGORY_LABEL, NOTICE_KIND_PHRASE, NOTICE_URGENCY_LABEL} from './copy';
import type {SearchParams} from './list-filters';
import {formatDate, isNotAffected} from './register-view';

/**
 * The notice inbox's rules, kept out of components so they can be tested: one row
 * per notice on one app (status belongs to the app), filtered and ordered as the
 * URL says, and the plain-words next step for each kind of notice.
 */

export type InboxRow = {notice: Notice; match: NoticeMatch};

/** Status groups the inbox filters on: open needs attention (new or reviewing). */
export const INBOX_STATUS = {open: 'open', snoozed: 'snoozed', handled: 'handled', handledRecently: 'handled_recently', all: FILTER_ALL} as const;
export const INBOX_STATUSES = Object.values(INBOX_STATUS);
export type InboxStatus = (typeof INBOX_STATUSES)[number];

/** `urgency` (the default) heads Act now, Due soon and To look at; `severity` is one list; `app` and `category` head each group. */
export const INBOX_GROUP = {urgency: 'urgency', severity: 'severity', app: 'app', category: 'category'} as const;
export const INBOX_GROUPS = Object.values(INBOX_GROUP);
export type InboxGroup = (typeof INBOX_GROUPS)[number];

export type InboxView = {
  status: InboxStatus;
  severity: NoticeSeverity | typeof FILTER_ALL;
  category: NoticeCategory | typeof FILTER_ALL;
  app: string;
  group: InboxGroup;
  /** The open drawer's match id, or empty. */
  notice: string;
};

export const DEFAULT_INBOX_VIEW: InboxView = {
  status: INBOX_STATUS.open,
  severity: FILTER_ALL,
  category: FILTER_ALL,
  app: FILTER_ALL,
  group: INBOX_GROUP.urgency,
  notice: '',
};

/** Most severe first; shared with the applications catalog's attention order. */
export const SEVERITY_RANK: Record<NoticeSeverity, number> = {
  [NOTICE_SEVERITY.critical]: 0,
  [NOTICE_SEVERITY.high]: 1,
  [NOTICE_SEVERITY.medium]: 2,
  [NOTICE_SEVERITY.unknown]: 3,
  [NOTICE_SEVERITY.low]: 4,
};

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? '';
const pick = <T extends string>(allowed: readonly T[], value: string, fallback: T): T =>
  (allowed as readonly string[]).includes(value) ? (value as T) : fallback;

export function inboxViewFrom(params: SearchParams): InboxView {
  return {
    status: pick(INBOX_STATUSES, first(params[UI_QUERY.status]), DEFAULT_INBOX_VIEW.status),
    severity: pick<NoticeSeverity | typeof FILTER_ALL>([...NOTICE_SEVERITIES, FILTER_ALL], first(params[UI_QUERY.severity]), FILTER_ALL),
    category: pick<NoticeCategory | typeof FILTER_ALL>([...NOTICE_CATEGORIES, FILTER_ALL], first(params[UI_QUERY.category]), FILTER_ALL),
    app: first(params[UI_QUERY.app]) || FILTER_ALL,
    group: pick(INBOX_GROUPS, first(params[UI_QUERY.group]), DEFAULT_INBOX_VIEW.group),
    notice: first(params[UI_QUERY.notice]),
  };
}

/** The query string for a view, leaving out defaults so the plain inbox stays `/notices`. */
export function inboxQuery(view: InboxView): string {
  const query = new URLSearchParams();
  const entries: [string, string, string][] = [
    [UI_QUERY.status, view.status, DEFAULT_INBOX_VIEW.status],
    [UI_QUERY.severity, view.severity, FILTER_ALL],
    [UI_QUERY.category, view.category, FILTER_ALL],
    [UI_QUERY.app, view.app, FILTER_ALL],
    [UI_QUERY.group, view.group, DEFAULT_INBOX_VIEW.group],
    [UI_QUERY.notice, view.notice, ''],
  ];
  for (const [name, value, fallback] of entries) {
    if (value !== fallback) {
      query.set(name, value);
    }
  }
  const text = query.toString();
  return text ? `?${text}` : '';
}

function matchesStatus(match: NoticeMatch, status: InboxStatus, today: string): boolean {
  if (status === INBOX_STATUS.all) {
    return true;
  }
  if (status === INBOX_STATUS.open) {
    return OPEN_MATCH_STATUSES.includes(match.status);
  }
  if (status === INBOX_STATUS.handledRecently) {
    return match.status === MATCH_STATUS.handled && (match.statusChangedAt ?? '').slice(0, 10) >= addDaysIso(today, -HANDLED_RECENTLY_DAYS);
  }
  return match.status === status;
}

/** The rows a view shows, most severe first (or by application), then the soonest date. `today` is a UTC date. */
export function inboxRows(notices: Notice[], view: InboxView, today = todayIso()): InboxRow[] {
  const rows = notices.flatMap((notice) =>
    notice.matches.filter((match) => match.resolvedAt === null).map((match) => ({notice, match})),
  );
  const shown = rows.filter(
    ({notice, match}) =>
      matchesStatus(match, view.status, today) &&
      (view.severity === FILTER_ALL || notice.severity === view.severity) &&
      (view.category === FILTER_ALL || notice.category === view.category) &&
      (view.app === FILTER_ALL || match.app.id === view.app),
  );
  return shown.sort((a, b) => {
    const byGroup =
      view.group === INBOX_GROUP.app
        ? a.match.app.name.localeCompare(b.match.app.name)
        : view.group === INBOX_GROUP.category
          ? NOTICE_CATEGORIES.indexOf(a.notice.category) - NOTICE_CATEGORIES.indexOf(b.notice.category)
          : 0;
    return (
      byGroup ||
      SEVERITY_RANK[a.notice.severity] - SEVERITY_RANK[b.notice.severity] ||
      (a.notice.dueOn ?? '9999').localeCompare(b.notice.dueOn ?? '9999') ||
      b.notice.lastSeenAt.localeCompare(a.notice.lastSeenAt)
    );
  });
}

export type InboxGroupRows = {key: string; label: string; rows: InboxRow[]};

/**
 * [70] How soon a notice on an app needs someone: an open critical or high one now, an open deadline soon, the other open
 * ones to look at. A snoozed or handled one is not urgent, however severe (brand.md: handled stays quiet).
 */
export function urgencyOf({notice, match}: {notice: Pick<Notice, 'severity' | 'category'>; match: Pick<NoticeMatch, 'status'>}): NoticeUrgency {
  if (!OPEN_MATCH_STATUSES.includes(match.status)) {
    return NOTICE_URGENCY.notOpen;
  }
  if (notice.severity === NOTICE_SEVERITY.critical || notice.severity === NOTICE_SEVERITY.high) {
    return NOTICE_URGENCY.actNow;
  }
  return notice.category === NOTICE_CATEGORY.deadline ? NOTICE_URGENCY.dueSoon : NOTICE_URGENCY.toLookAt;
}

/**
 * The rows under one heading per urgency, application or kind, in the order `inboxRows` gives (empty urgency groups are
 * left out); one unnamed group when not grouped.
 */
export function inboxGroups(rows: InboxRow[], group: InboxGroup): InboxGroupRows[] {
  if (group === INBOX_GROUP.severity) {
    return [{key: group, label: '', rows}];
  }
  if (group === INBOX_GROUP.urgency) {
    return NOTICE_URGENCIES.map((urgency) => ({key: urgency, label: NOTICE_URGENCY_LABEL[urgency], rows: rows.filter((row) => urgencyOf(row) === urgency)})).filter(
      (urgencyGroup) => urgencyGroup.rows.length > 0,
    );
  }
  const groups = new Map<string, InboxGroupRows>();
  for (const row of rows) {
    const key = group === INBOX_GROUP.app ? row.match.app.id : row.notice.category;
    const label = group === INBOX_GROUP.app ? row.match.app.name : NOTICE_CATEGORY_LABEL[row.notice.category];
    const known = groups.get(key) ?? {key, label, rows: []};
    known.rows.push(row);
    groups.set(key, known);
  }
  return [...groups.values()];
}

/** True when a filter other than status narrows the list, so an empty list says "no match", not "nothing open". */
export function hasNarrowingFilters(view: InboxView): boolean {
  return view.severity !== FILTER_ALL || view.category !== FILTER_ALL || view.app !== FILTER_ALL;
}

/** Rows that still need someone: open status on an open notice. Used for the nav count. */
export function openCount(notices: Notice[]): number {
  return inboxRows(notices, DEFAULT_INBOX_VIEW).length;
}

/** [70] Of the open rows, the ones to act on now (critical and high), for the page's header. */
export function actNowCount(notices: Notice[]): number {
  return inboxRows(notices, DEFAULT_INBOX_VIEW).filter((row) => urgencyOf(row) === NOTICE_URGENCY.actNow).length;
}

/**
 * [77] A deadline notice's tag: "Passed" when its date is behind (the loudest), "Due today", "Due tomorrow" or "Due in N
 * days", flagged as soon within COMING_UP_SOON_DAYS. Null for any other notice, or one with no date.
 */
export function deadlineTag(notice: Pick<Notice, 'category' | 'dueOn'>, today: string): {label: string; tone: ComingUpTone} | null {
  if (notice.category !== NOTICE_CATEGORY.deadline || !notice.dueOn) return null;
  const behind = daysBetween(today, notice.dueOn.slice(0, 10));
  // A deadline still ahead in its own time zone can be a day behind today's UTC date ([34] isDeadlineAhead, comingUpTag):
  // that is its last day, not passed.
  if (behind < -1) return {label: 'Passed', tone: COMING_UP_TONE.passed};
  const days = Math.max(0, behind);
  const label = days === 0 ? 'Due today' : days === 1 ? 'Due tomorrow' : `Due in ${days} days`;
  return {label, tone: days <= COMING_UP_SOON_DAYS ? COMING_UP_TONE.soon : COMING_UP_TONE.later};
}

/**
 * [77] An open notice that needs someone today: critical or high, or a deadline that has passed or falls within
 * COMING_UP_SOON_DAYS. The Overview's count and queue, and the side nav's Overview count, are these.
 */
export function needsYouToday(row: InboxRow, today: string): boolean {
  if (!OPEN_MATCH_STATUSES.includes(row.match.status)) return false;
  if (urgencyOf(row) === NOTICE_URGENCY.actNow) return true;
  const tag = deadlineTag(row.notice, today);
  return tag !== null && tag.tone !== COMING_UP_TONE.later;
}

/** [77] What needs someone today, in the inbox's order (most severe first). */
export function todayQueue(notices: Notice[], today = todayIso()): InboxRow[] {
  return inboxRows(notices, DEFAULT_INBOX_VIEW, today).filter((row) => needsYouToday(row, today));
}

/** [77] "2 security advisories · 1 renewal decision": what kinds of thing these rows are, most first. */
export function kindSummary(rows: InboxRow[]): string {
  const counts = new Map<NoticeCategory, number>();
  for (const {notice} of rows) counts.set(notice.category, (counts.get(notice.category) ?? 0) + 1);
  return [...counts]
    .sort((a, b) => b[1] - a[1] || NOTICE_CATEGORIES.indexOf(a[0]) - NOTICE_CATEGORIES.indexOf(b[0]))
    .map(([category, count]) => `${count} ${NOTICE_KIND_PHRASE[category][count === 1 ? 0 : 1]}`)
    .join(' · ');
}

/**
 * [71] The headline of an application's page: its open notices as a count, never its score ("counts lead, scores
 * support"). The critical ones lead when there are any.
 */
export function openNoticesHeadline(rows: InboxRow[]): {count: number; words: string} {
  const notices = (count: number) => (count === 1 ? 'notice' : 'notices');
  const critical = rows.filter((row) => row.notice.severity === NOTICE_SEVERITY.critical).length;
  if (critical > 0) {
    return {count: critical, words: `critical of ${rows.length} open ${notices(rows.length)}`};
  }
  return {count: rows.length, words: rows.length === 0 ? 'open notices' : `open ${notices(rows.length)}, none critical`};
}

/** [71] How many open notices of each severity an application has, for its breakdown. */
export function severityCounts(rows: InboxRow[]): Record<NoticeSeverity, number> {
  const counts = Object.fromEntries(NOTICE_SEVERITIES.map((severity) => [severity, 0])) as Record<NoticeSeverity, number>;
  for (const row of rows) counts[row.notice.severity] += 1;
  return counts;
}

/**
 * What to do, in plain words, for one notice on one app (spec §6: what to do comes
 * before the source). A date already past (`today`, UTC YYYY-MM-DD) is said to have passed.
 */
export function nextStep(notice: Notice, match: NoticeMatch, today: string): string {
  const app = match.app.name;
  const date = notice.dueOn ? formatDate(notice.dueOn) : null;
  const hasPassed = notice.dueOn !== null && notice.dueOn < today;
  switch (notice.category) {
    case NOTICE_CATEGORY.security:
      return `Upgrade ${match.component} on ${app} to a version without ${notice.externalId ?? 'this advisory'}, mark it Not affected if your version is fixed outside the registry, or record why the risk is accepted.`;
    case NOTICE_CATEGORY.lifecycle:
      return hasPassed
        ? `Support ended on ${date}: move ${app} to a supported version now, and assign someone to own it.`
        : `Plan the move of ${app} to a supported version${date ? ` before ${date}` : ''}, and assign someone to own it.`;
    case NOTICE_CATEGORY.outage:
      return `Check the provider's status page; if ${app} is affected, tell its users and follow the provider's updates.`;
    case NOTICE_CATEGORY.deadline:
      // [36] Handling the notice is not a decision: the deadline keeps counting towards licence health until one is recorded.
      return `${
        hasPassed
          ? `The deadline for ${app} passed on ${date}: check whether it renewed, and record what was decided`
          : `Decide whether to renew, cancel or renegotiate ${app}${date ? ` before ${date}` : ' before the deadline'}, and record the decision`
      } on its Licences tab. Marking this notice handled does not record a decision: the deadline counts towards ${app}'s licence health until one is recorded.`;
    case NOTICE_CATEGORY.pricing:
      return `Check what the change costs ${app}${date ? ` from ${date}` : ''}, then budget for it or renegotiate. Mark it handled with what you decided: until then it counts towards ${app}'s pricing health.`;
    case NOTICE_CATEGORY.licensing:
      return `Check that ${app} still meets the new terms${date ? ` from ${date}` : ''}. Mark it handled with what you decided: until then it counts towards ${app}'s licence health.`;
    default:
      return `Review what changed and record what you decide for ${match.app.name}.`;
  }
}

/** [129] A package as "Not affected…" needs it: its id, version and the advisories found on it. */
export type NotAffectedPackage = Pick<Dependency, 'id' | 'name' | 'currentVersion' | 'sourceHost' | 'advisories'>;

/**
 * [129] The package and the advisory monitoring found that a security notice on an app is about, when a person may mark
 * it Not affected there: found under the notice's id or one of its aliases, and not marked already. Null for any other
 * notice, including an id recorded by hand, which is removed from the package instead.
 */
export function notAffectedChoice({notice, match}: InboxRow, packages: NotAffectedPackage[]): {dependency: NotAffectedPackage; advisory: Advisory} | null {
  const id = notice.externalId?.toUpperCase();
  const dependency = packages.find((candidate) => candidate.name === match.component);
  if (notice.category !== NOTICE_CATEGORY.security || !id || !dependency) return null;
  const advisory = dependency.advisories.find((candidate) => !isNotAffected(candidate) && [candidate.id, ...candidate.aliases].some((name) => name.toUpperCase() === id));
  return advisory ? {dependency, advisory} : null;
}

/** Snoozes can only be set for a later day; the date input's minimum. */
export function tomorrow(today: string): string {
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

export {MATCH_STATUS};
