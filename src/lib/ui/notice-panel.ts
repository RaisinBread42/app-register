import {COMING_UP_TONE, MATCH_STATUS, NOTICE_CATEGORY, NOTICE_ORIGIN, OPEN_MATCH_STATUSES, type ComingUpTone} from '@/lib/constants';
import type {MonitoringSource, Notice} from './api-client';
import {MANUAL_COVERAGE, MATCH_STATUS_LABEL, NOTICE_CATEGORY_LABEL, NOTICE_SEVERITY_LABEL, NOTICE_SEVERITY_VARIANT} from './copy';
import {DEFAULT_INBOX_VIEW, deadlineTag, inboxRows, type InboxRow} from './notice-inbox';
import {lastSuccessfulCheck} from './overview';
import {formatDate, formatDateTime, timeAgo} from './register-view';

/**
 * [77] The Notices screen's rows and selected-notice panel, in words (the approved mockup): kept out of the components so
 * they can be tested. The inbox's own rules (grouping, urgency, next step) stay in notice-inbox.ts.
 */

type SeverityVariant = (typeof NOTICE_SEVERITY_VARIANT)[keyof typeof NOTICE_SEVERITY_VARIANT];
export type NoticePill = {label: string; variant: SeverityVariant | 'error' | 'warning' | 'neutral'};

/** How loud a deadline or coming date reads as a pill: passed is the loudest, soon is amber, later is quiet. */
export const DEADLINE_VARIANT: Record<ComingUpTone, NoticePill['variant']> = {
  [COMING_UP_TONE.passed]: 'error',
  [COMING_UP_TONE.soon]: 'warning',
  [COMING_UP_TONE.later]: 'neutral',
};

const ORIGIN_LABEL = {[NOTICE_ORIGIN.external]: 'Outside source', [NOTICE_ORIGIN.person]: 'Entered by a person'} as const;

const isOpen = (row: InboxRow) => OPEN_MATCH_STATUSES.includes(row.match.status);

/**
 * A row's pill: a deadline says when ("Due in 6 days", "Passed") instead of its severity, in its urgency's colour while it
 * is open; a snoozed or handled one stays quiet (brand.md). Any other notice shows its severity.
 */
export function noticePill(row: InboxRow, today: string): NoticePill {
  const tag = deadlineTag(row.notice, today);
  if (tag) return {label: tag.label, variant: isOpen(row) ? DEADLINE_VARIANT[tag.tone] : 'neutral'};
  return {label: NOTICE_SEVERITY_LABEL[row.notice.severity], variant: NOTICE_SEVERITY_VARIANT[row.notice.severity]};
}

/** "Harbour Bookings · 20 min ago": the application, and when the notice was found on it. */
export function rowMeta(row: InboxRow, now: Date): string {
  return `${row.match.app.name} · ${timeAgo(row.match.firstSeenAt, now)}`;
}

/** "Security advisory · New · not assigned": the kind, the status (with a snooze's end) and the owner, beside the pill. */
export function panelMeta({notice, match}: InboxRow): string {
  const status =
    match.status === MATCH_STATUS.snoozed && match.snoozedUntil ? `${MATCH_STATUS_LABEL[match.status]} until ${formatDate(match.snoozedUntil)}` : MATCH_STATUS_LABEL[match.status];
  return [NOTICE_CATEGORY_LABEL[notice.category], status, match.assignee ? `assigned to ${match.assignee.name}` : 'not assigned'].join(' · ');
}

/**
 * The part of the application a notice is about, for "Affects Harbour Bookings, which uses xlsx 0.20.3.": the package
 * and version for an advisory, the hosting for an end of support or an incident; null when it is the application itself.
 */
export function affectsDetail({notice, match}: InboxRow): string | null {
  if (notice.category === NOTICE_CATEGORY.security) return `which uses ${[match.component, match.version].filter(Boolean).join(' ')}`;
  if (notice.category === NOTICE_CATEGORY.lifecycle || notice.category === NOTICE_CATEGORY.outage) return `which runs on ${match.component}`;
  return null;
}

/** "Also on this package": the other open advisories on the same application and package, most severe first. */
export function alsoOnThisPackage(row: InboxRow, notices: Notice[]): InboxRow[] {
  if (row.notice.category !== NOTICE_CATEGORY.security) return [];
  return inboxRows(notices, DEFAULT_INBOX_VIEW).filter(
    (other) => other.notice.id !== row.notice.id && other.match.app.id === row.match.app.id && other.match.component === row.match.component,
  );
}

/** One of those, in a line: "Regular expression denial of service (GHSA-5pgg-2g8v-p4x9), Medium"; an ID already in the title is not repeated. */
export function otherNoticeLine({notice}: InboxRow): string {
  const id = notice.externalId && !notice.title.includes(notice.externalId) ? ` (${notice.externalId})` : '';
  return `${notice.title}${id}, ${NOTICE_SEVERITY_LABEL[notice.severity]}`;
}

/**
 * Where a notice came from and how fresh it is: "Outside source · first found 29 Nov 2026, 20:09 UTC · last checked 4
 * min ago". [36] One a person entered is never "checked": it says who it came from, when, and that coverage is manual.
 */
export function sourceLine(notice: Notice, isEntered: boolean, now: Date): string {
  if (isEntered) return [ORIGIN_LABEL[notice.origin], `Entered ${formatDateTime(notice.firstSeenAt)}`, MANUAL_COVERAGE].join(' · ');
  return [
    ORIGIN_LABEL[notice.origin],
    notice.publishedAt ? `published ${formatDateTime(notice.publishedAt)}` : null,
    `first found ${formatDateTime(notice.firstSeenAt)}`,
    `last checked ${timeAgo(notice.lastSeenAt, now)}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** The header's freshness: "checked 4 min ago" from the last time any source answered, or why there is no such time. */
export function checkedLine(sources: MonitoringSource[], now: Date): string {
  const last = lastSuccessfulCheck(sources);
  return last ? `checked ${timeAgo(last, now)}` : 'not checked yet';
}
