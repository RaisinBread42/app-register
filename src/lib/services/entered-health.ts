import {
  ENTERED_NOTICE_DIMENSION,
  ENTERED_NOTICE_POINTS,
  HEALTH_DIMENSION,
  MATCH_CONFIDENCE,
  type EnteredNoticeCategory,
  type HealthDimension,
  type EnteredNoticeSeverity,
} from '@/lib/constants';
import type {Finding} from './health';

/**
 * [36] The licence and pricing share of an app's health. No source checks licensing or
 * pricing, so these dimensions count only what a person entered (licensing and pricing
 * notices not yet handled) and, for licence, an undecided cancellation deadline that is
 * due or passed. With none of that, the dimension is not monitored: never healthy, and no
 * number is made up for it. Pure functions, no database and no network.
 */

/** What scoring reads about an entered licensing or pricing notice that still counts for the app. */
export type EnteredNoticeFacts = {category: EnteredNoticeCategory; severity: EnteredNoticeSeverity; title: string; effectiveOn: string | null};

/** An undecided cancellation deadline within the notice window or passed, and how pressing it is (contracts.ts `deadlineSeverity`). */
export type DeadlineFacts = {on: string; severity: EnteredNoticeSeverity; isOverdue: boolean};

/** The dimension's findings, or undefined when nothing was entered for it: not monitored. */
export function enteredFindings(dimension: HealthDimension, notices: EnteredNoticeFacts[], deadline: DeadlineFacts | null): Finding[] | undefined {
  const findings = [
    ...(dimension === HEALTH_DIMENSION.licence && deadline ? [deadlineFinding(deadline)] : []),
    ...notices.filter((notice) => ENTERED_NOTICE_DIMENSION[notice.category] === dimension).map((notice) => noticeFinding(dimension, notice)),
  ];
  return findings.length ? findings : undefined;
}

function deadlineFinding(deadline: DeadlineFacts): Finding {
  return {
    dimension: HEALTH_DIMENSION.licence,
    label: deadline.isOverdue ? `Cancellation deadline passed on ${deadline.on} with no decision` : `Cancellation deadline on ${deadline.on}`,
    detail: `From the contract on the Licences tab; no decision recorded (${deadline.severity})`,
    points: ENTERED_NOTICE_POINTS[deadline.severity],
    confidence: MATCH_CONFIDENCE.high,
    dueOn: deadline.on,
  };
}

function noticeFinding(dimension: HealthDimension, notice: EnteredNoticeFacts): Finding {
  const effective = notice.effectiveOn ? `, effective ${notice.effectiveOn}` : '';
  return {
    dimension,
    label: notice.title,
    detail: `Entered by a person (${notice.severity}${effective}); counts until it is marked handled`,
    points: ENTERED_NOTICE_POINTS[notice.severity],
    confidence: MATCH_CONFIDENCE.high,
    // An effective date is when a change starts, not a deadline to act by: v2 does not weigh it by time.
    dueOn: null,
  };
}
