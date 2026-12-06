import {
  CIMA_INCIDENT_AFFECTED_KIND,
  CIMA_INCIDENT_CHECK,
  CIMA_INCIDENT_CHECK_STATUS,
  CIMA_INCIDENT_CHECK_STATUSES,
  CIMA_INCIDENT_MATERIALITIES,
  CIMA_INCIDENT_MATERIALITY,
  CIMA_INCIDENT_SEVERITIES,
  CIMA_INCIDENT_SEVERITY,
  CIMA_NOTIFICATION_SOURCE,
  NOTIFICATION_CLOCK,
  NOTIFICATION_KIND,
  NOTIFICATION_METHOD,
  NOTIFICATION_METHODS,
  NOTIFICATION_STATUS,
  type CimaNotificationSource,
  type IncidentAffectedKind,
  type IncidentCheck,
  type IncidentCheckStatus,
  type IncidentMateriality,
  type IncidentSeverity,
  type NotificationClock,
  type NotificationKind,
  type NotificationMethod,
  type NotificationStatus,
} from '@/lib/constants';
import {hoursLeft} from '@/lib/cima-incidents';

/** [100] Words for the Incidents tab. They say what was recorded and what is due; they never judge the entity. */

export const SEVERITY_LABEL: Record<IncidentSeverity, string> = {
  [CIMA_INCIDENT_SEVERITY.low]: 'Low',
  [CIMA_INCIDENT_SEVERITY.medium]: 'Medium',
  [CIMA_INCIDENT_SEVERITY.high]: 'High',
  [CIMA_INCIDENT_SEVERITY.critical]: 'Critical',
  [CIMA_INCIDENT_SEVERITY.unknown]: 'Unknown',
};

export const MATERIALITY_LABEL: Record<IncidentMateriality, string> = {
  [CIMA_INCIDENT_MATERIALITY.material]: 'Material',
  [CIMA_INCIDENT_MATERIALITY.potentiallyMaterial]: 'Potentially material',
  [CIMA_INCIDENT_MATERIALITY.notMaterial]: 'Not material',
  [CIMA_INCIDENT_MATERIALITY.unknown]: 'Unknown',
};

export const AFFECTED_KIND_LABEL: Record<IncidentAffectedKind, string> = {
  [CIMA_INCIDENT_AFFECTED_KIND.asset]: 'Asset',
  [CIMA_INCIDENT_AFFECTED_KIND.provider]: 'Provider',
};

export const CHECK_LABEL: Record<IncidentCheck, string> = {
  [CIMA_INCIDENT_CHECK.systemsRecovery]: 'Systems recovered',
  [CIMA_INCIDENT_CHECK.integrity]: 'Integrity confirmed',
  [CIMA_INCIDENT_CHECK.dataRecovery]: 'Data recovered',
};

export const CHECK_STATUS_LABEL: Record<IncidentCheckStatus, string> = {
  [CIMA_INCIDENT_CHECK_STATUS.unresolved]: 'Unresolved',
  [CIMA_INCIDENT_CHECK_STATUS.done]: 'Done',
  [CIMA_INCIDENT_CHECK_STATUS.notApplicable]: 'Not applicable',
};

export const NOTIFICATION_KIND_LABEL: Record<NotificationKind, string> = {
  [NOTIFICATION_KIND.initial]: 'Notification',
  [NOTIFICATION_KIND.followUp]: 'Follow-up update',
};

export const NOTIFICATION_STATUS_LABEL: Record<NotificationStatus, string> = {
  [NOTIFICATION_STATUS.draft]: 'Draft',
  [NOTIFICATION_STATUS.approved]: 'Approved, not sent',
  [NOTIFICATION_STATUS.sent]: 'Sent',
};

export const NOTIFICATION_METHOD_LABEL: Record<NotificationMethod, string> = {
  [NOTIFICATION_METHOD.email]: 'Email',
  [NOTIFICATION_METHOD.portal]: 'Online portal',
  [NOTIFICATION_METHOD.letter]: 'Letter',
  [NOTIFICATION_METHOD.other]: 'Other',
};

/** Each clock state as a tag: colour means state, so only overdue and notify-now are red. */
export const CLOCK_TAG: Record<NotificationClock, {label: string; tone: 'error' | 'warning' | 'success' | 'neutral'}> = {
  [NOTIFICATION_CLOCK.overdue]: {label: 'Overdue', tone: 'error'},
  [NOTIFICATION_CLOCK.notifyNow]: {label: 'Notify now', tone: 'error'},
  [NOTIFICATION_CLOCK.reviewUrgently]: {label: 'Review urgently', tone: 'warning'},
  [NOTIFICATION_CLOCK.sentLate]: {label: 'Sent after the limit', tone: 'warning'},
  [NOTIFICATION_CLOCK.sent]: {label: 'Sent', tone: 'success'},
  [NOTIFICATION_CLOCK.notRequired]: {label: 'Not material', tone: 'neutral'},
};

/** [100] An overdue incident reclassified not material after its limit passed: the miss stands, and says why it is shown. */
export const MISSED_TAG = {label: 'Missed: reclassified as not material', tone: 'error'} as const;

/** The tag for where an incident stands on the clock. */
export function clockTag(incident: {clock: NotificationClock; missedAt: Date | string | null}): {label: string; tone: (typeof CLOCK_TAG)[NotificationClock]['tone']} {
  return incident.missedAt && incident.clock === NOTIFICATION_CLOCK.overdue ? MISSED_TAG : CLOCK_TAG[incident.clock];
}

/** The time the clock started, marked when a correction moved it earlier than first recorded. */
export function discoveredCell(incident: {discoveredAt: string; clockStartAt: string}, timeZone: string): string {
  const start = formatInZone(incident.clockStartAt, timeZone);
  return incident.clockStartAt === incident.discoveredAt ? start : `${start} (corrected)`;
}

/** Said on an incident that should have alerted its compliance owners but has none to email. */
export const NO_ONE_ALERTED_COPY = 'No one was alerted: add a compliance owner';

/** "1 Dec 2026, 14:00 · Email (recorded 2 Dec 2026, 09:00)", and whether it was sent before its approval in the app. */
export function sentLine(row: {sentAt: string | null; sentMethod: NotificationMethod | null; sentRecordedAt: string | null; approvedAt: string | null}, timeZone: string): string {
  if (!row.sentAt || !row.sentMethod) {
    return '';
  }
  const recorded = row.sentRecordedAt ? ` (recorded ${formatInZone(row.sentRecordedAt, timeZone)})` : '';
  const early = row.approvedAt && row.sentAt < row.approvedAt ? '. Sent before approval in the app' : '';
  return `${formatInZone(row.sentAt, timeZone)} · ${NOTIFICATION_METHOD_LABEL[row.sentMethod]}${recorded}${early}`;
}

export const SEVERITY_OPTIONS = CIMA_INCIDENT_SEVERITIES.map((value) => ({value, label: SEVERITY_LABEL[value]}));
export const MATERIALITY_OPTIONS = CIMA_INCIDENT_MATERIALITIES.map((value) => ({value, label: MATERIALITY_LABEL[value]}));
export const CHECK_STATUS_OPTIONS = CIMA_INCIDENT_CHECK_STATUSES.map((value) => ({value, label: CHECK_STATUS_LABEL[value]}));
export const NOTIFICATION_METHOD_OPTIONS = NOTIFICATION_METHODS.map((value) => ({value, label: NOTIFICATION_METHOD_LABEL[value]}));

/** R1v2 8.1 in plain words: said wherever the clock is shown. */
export const OUTER_LIMIT_COPY = '72 hours from discovery is the outer limit, not a waiting period: CIMA expects a material or potentially material incident to be notified immediately, in writing.';
/** R1v2 8.2 in plain words. */
export const CONSULT_COPY = 'Its seriousness is not known yet. Review it urgently, and when in doubt, consult CIMA.';

/** What the clock asks of the reader now, in one sentence. */
export function clockSentence(clock: NotificationClock, deadline: Date, now: Date): string {
  const left = hoursLeft(deadline, now);
  switch (clock) {
    case NOTIFICATION_CLOCK.overdue:
      return 'The 72-hour limit has passed with no notification recorded as sent.';
    case NOTIFICATION_CLOCK.notifyNow:
      return `Notify CIMA now. ${left} ${left === 1 ? 'hour' : 'hours'} left before the outer limit.`;
    case NOTIFICATION_CLOCK.reviewUrgently:
      return `${CONSULT_COPY} ${left} ${left === 1 ? 'hour' : 'hours'} left before the outer limit.`;
    case NOTIFICATION_CLOCK.sentLate:
      return 'The notification was recorded as sent after the 72-hour limit.';
    case NOTIFICATION_CLOCK.sent:
      return 'The notification was recorded as sent within the 72-hour limit.';
    default:
      return 'Classified not material: no notification is due under R1v2 8.1.';
  }
}

/**
 * The deadlines the verified sources set, one row each. Where a source sets none, the row says so: a gap, never a guess.
 */
const DEADLINE_COPY: Record<CimaNotificationSource, {what: string; deadline: string}> = {
  initial: {what: 'First notification to CIMA, in writing', deadline: 'Immediately; 72 hours from discovery at the latest'},
  followUp: {what: 'Updates to CIMA until all material details are given and the incident is contained', deadline: 'Gap: the verified sources set no interval (CIMA may set one, R2 16.4)'},
  affectedPersons: {what: 'Notice to affected persons when non-public information is breached or a service disrupted', deadline: 'Gap: the verified sources set no deadline'},
};
export const DEADLINE_ROWS = (Object.keys(CIMA_NOTIFICATION_SOURCE) as CimaNotificationSource[]).map((key) => ({key, ...DEADLINE_COPY[key]}));

/** "R1v2 8.1": where a deadline row comes from. */
export const sourceRef = (key: CimaNotificationSource) => `${CIMA_NOTIFICATION_SOURCE[key].sourceId} ${CIMA_NOTIFICATION_SOURCE[key].clauseRef}`;

/** "1 Dec 2026, 10:00": an instant as the entity's clock reads it (the page names the time zone once). */
export function formatInZone(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', {day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone}).format(new Date(iso));
}

/**
 * [100] AC6: the incidents that override any positive summary on the Overview: overdue first, then those to notify now.
 * An overdue notification is always critical, and stays here until the incident is closed.
 */
export function incidentsNeedingAttention<T extends {clock: NotificationClock; closedAt: Date | string | null}>(incidents: T[]): T[] {
  const urgent: NotificationClock[] = [NOTIFICATION_CLOCK.overdue, NOTIFICATION_CLOCK.notifyNow];
  return incidents.filter((incident) => !incident.closedAt && urgent.includes(incident.clock)).sort((a, b) => urgent.indexOf(a.clock) - urgent.indexOf(b.clock));
}
