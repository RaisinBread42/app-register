import {AUDIT_ACTION, MATCH_STATUS, NOTICE_SOURCE_NAME, type ContractDecision, type MatchStatus} from '@/lib/constants';
import type {AuditEvent} from './api-client';
import {AUDIT_ACTION_LABEL, CONTRACT_DECISION_LABEL, MATCH_STATUS_LABEL} from './copy';
import {formatDate, formatDateTime, timeAgo} from './register-view';

/** How a score-change event reads when there was no score before or after. */
const NO_SCORE = 'none';

const USER_ACTIONS: readonly string[] = [AUDIT_ACTION.userAdded, AUDIT_ACTION.userRoleChanged, AUDIT_ACTION.userRemoved];
const OWNER_ACTIONS: readonly string[] = [AUDIT_ACTION.appOwnerChanged, AUDIT_ACTION.appBackupOwnerChanged];
const ASSIGN_ACTIONS: readonly string[] = [AUDIT_ACTION.noticeAssigned, AUDIT_ACTION.noticeAssignmentUndone];
const SOURCE_ACTIONS: readonly string[] = [AUDIT_ACTION.noticeOpened, AUDIT_ACTION.noticeResolved];
/** [79] Access events name the person by id: in toValue when recorded, in fromValue when marked removed. */
const ACCESS_ACTIONS: readonly string[] = [AUDIT_ACTION.accessAdded, AUDIT_ACTION.accessRemoved];
/** A person an event names by id: their name now, "nobody" for none, or a note that they are gone. */
const who = (id: string | null, name: string | null) => (id ? (name ?? 'someone no longer in People') : 'nobody');
/** Actions whose summary already ends with the note. */
const NOTE_IN_SUMMARY: readonly string[] = [
  AUDIT_ACTION.noticeOpened,
  AUDIT_ACTION.noticeResolved,
  AUDIT_ACTION.scoreChanged,
  AUDIT_ACTION.notificationsChanged,
  AUDIT_ACTION.alertsDryRun,
  AUDIT_ACTION.alertAcknowledged,
  AUDIT_ACTION.alertRetried,
  AUDIT_ACTION.notAffectedMarked,
  AUDIT_ACTION.notAffectedWithdrawn,
];
/** Actions on an app itself, not on one of its notices: the line names the app. */
const APP_ACTIONS: readonly string[] = [
  AUDIT_ACTION.appArchived,
  AUDIT_ACTION.appUnarchived,
  AUDIT_ACTION.alertAcknowledged,
  AUDIT_ACTION.alertRetried,
  AUDIT_ACTION.relationshipAdded,
  AUDIT_ACTION.relationshipRemoved,
  AUDIT_ACTION.repositoryLinked,
];

/** What happened, in words: who, what, to which notice on which app (or which app), and the new status when there is one. */
export function activitySummary(event: AuditEvent): string {
  if (event.action === AUDIT_ACTION.notificationsChanged || event.action === AUDIT_ACTION.alertsDryRun) {
    // [35] "Ada changed the deadline reminders of the workspace: Recipients: owner and backup owner; sending on"
    return `${event.actor} ${AUDIT_ACTION_LABEL[event.action]} the workspace: ${event.note ?? ''}`;
  }
  if (event.action === AUDIT_ACTION.noticeSummariesChanged) {
    // [46] "Morgan Admin turned generated notice summaries on"
    return `${event.actor} ${AUDIT_ACTION_LABEL[event.action]} ${event.toValue ?? ''}`;
  }
  if (event.action === AUDIT_ACTION.scoringChanged) {
    return `${event.actor} ${AUDIT_ACTION_LABEL[event.action]} the workspace from ${event.fromValue} to ${event.toValue}`;
  }
  if (event.action === AUDIT_ACTION.scoreChanged) {
    // [33] "Score of Northwind Portal: 83 → 58. Hosting check: new: … (−25)"
    return `Score of ${event.appName ?? 'an application'}: ${event.fromValue ?? NO_SCORE} → ${event.toValue ?? NO_SCORE}${event.note ? `. ${event.note}` : ''}`;
  }
  if (event.action === AUDIT_ACTION.agentApproved || event.action === AUDIT_ACTION.agentRevoked || event.action === AUDIT_ACTION.agentChanged) {
    // [59] "Ada Admin connected an AI agent: Claude"
    return `${event.actor} ${AUDIT_ACTION_LABEL[event.action]} ${event.toValue ?? event.fromValue ?? ''}`;
  }
  if (USER_ACTIONS.includes(event.action)) {
    // [37] "Ada Admin changed a user's role in the workspace: member → admin"
    return `${event.actor} ${AUDIT_ACTION_LABEL[event.action]} the workspace: ${[event.fromValue, event.toValue].filter(Boolean).join(' → ')}`;
  }
  if (SOURCE_ACTIONS.includes(event.action)) {
    // [50] "OSV reported “Prototype pollution in lodash” for Portal (critical): Portal uses lodash 4.17.20, …"
    const severity = event.toValue ? ` (${event.toValue})` : '';
    const notice = event.noticeTitle ? `“${event.noticeTitle}”` : 'A notice';
    const reason = event.note ? `: ${event.note}` : '';
    if (event.noticeSource === NOTICE_SOURCE_NAME.manual) {
      // [51] From facts a person entered (a contract's deadline, an end-of-support date): no outside source spoke.
      const happened = event.action === AUDIT_ACTION.noticeOpened ? 'now applies to' : 'no longer applies to';
      return `${notice} ${happened} ${event.appName ?? 'an application'}${severity}, from what a person entered${reason}`;
    }
    return `${event.noticeSource ?? 'A source'} ${AUDIT_ACTION_LABEL[event.action]} ${notice === 'A notice' ? 'a notice' : notice} for ${event.appName ?? 'an application'}${severity}${reason}`;
  }
  if (ACCESS_ACTIONS.includes(event.action)) {
    // [79] "Ada recorded access to Portal: Lee Leaver" (the note, how or why, is on the detail line)
    return `${event.actor} ${AUDIT_ACTION_LABEL[event.action]} ${event.appName ?? 'an application'}: ${who(event.toValue ?? event.fromValue, event.toName ?? event.fromName)}`;
  }
  if (OWNER_ACTIONS.includes(event.action)) {
    // [50] "Ada changed the owner of Portal: Ben Backup → Cara New"
    return `${event.actor} ${AUDIT_ACTION_LABEL[event.action]} ${event.appName ?? 'an application'}: ${who(event.fromValue, event.fromName)} → ${who(event.toValue, event.toName)}`;
  }
  if (event.action === AUDIT_ACTION.notAffectedMarked || event.action === AUDIT_ACTION.notAffectedWithdrawn) {
    // [129] "Morgan Admin marked GHSA-4r6h-8v6p-xvw6 Not affected on xlsx 0.20.3 (reason recorded) in Contoso Reports"
    const advisory = event.action === AUDIT_ACTION.notAffectedMarked ? `${event.toValue} Not affected on` : `${event.fromValue} for`;
    return `${event.actor} ${AUDIT_ACTION_LABEL[event.action]} ${advisory} ${event.note ?? 'a package'} in ${event.appName ?? 'an application'}`;
  }
  if (event.action === AUDIT_ACTION.contractDecided) {
    const deadline = event.fromValue ? ` at the ${formatDate(event.fromValue)} deadline` : '';
    return `${event.actor} ${AUDIT_ACTION_LABEL[event.action]} ${event.appName ?? 'an application'}: ${CONTRACT_DECISION_LABEL[event.toValue as ContractDecision]}${deadline}`;
  }
  const until = event.toValue === MATCH_STATUS.snoozed && event.snoozedUntil ? ` until ${formatDate(event.snoozedUntil)}` : '';
  const status = event.toValue && event.toValue in MATCH_STATUS_LABEL ? ` (now ${MATCH_STATUS_LABEL[event.toValue as MatchStatus]}${until})` : '';
  const target =
    APP_ACTIONS.includes(event.action)
      ? `${event.appName ?? 'an application'}${event.note ? `: ${event.note}` : ''}`
      : `${event.noticeTitle ? `“${event.noticeTitle}”` : 'a notice'}${event.appName ? `${event.action === AUDIT_ACTION.noticeLinked ? ' to' : ' on'} ${event.appName}` : ''}`;
  // [50] An assignment names who it moved from and to.
  const people = ASSIGN_ACTIONS.includes(event.action) ? `: ${who(event.fromValue, event.fromName)} → ${who(event.toValue, event.toName)}` : '';
  return `${event.actor} ${AUDIT_ACTION_LABEL[event.action]} ${target}${status}${people}`;
}

/** The line under a summary in a full list: when, and the note unless the summary already says it (a score change). */
export function activityDetail(event: AuditEvent): string {
  const note = NOTE_IN_SUMMARY.includes(event.action) ? null : event.note;
  // [160] A Not affected mark's reason, in the person's words.
  const reason = event.reason ? `Reason: ${event.reason}` : null;
  return [formatDateTime(event.occurredAt), note, reason].filter(Boolean).join(' · ');
}

/** [77] One history row for the Overview's Recently: what happened, and how long ago ("20 min ago"), from the page's `now`. */
export function activityLine(event: AuditEvent, now: Date): {summary: string; when: string} {
  return {summary: activitySummary(event), when: timeAgo(event.occurredAt, now)};
}
