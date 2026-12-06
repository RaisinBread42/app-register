import {
  CIMA_INCIDENT_CHECK_STATUS,
  CIMA_INCIDENT_MATERIALITY,
  CIMA_INCIDENT_SEVERITY,
  CIMA_NOTIFICATION_SOURCE,
  MS_PER_HOUR,
  NOTIFIABLE_MATERIALITIES,
  NOTIFICATION_CLOCK,
  type IncidentCheckStatus,
  type IncidentMateriality,
  type IncidentSeverity,
  type NotificationClock,
} from '@/lib/constants';

/**
 * [100] The CIMA notification clock (spec F09, T09; R1v2 8.1 and 8.2). Pure, so the server and the pages agree.
 *
 * - The clock starts at discovery: the earliest of the original time and every correction ever made, so a correction
 *   never buys time. Classifying the incident never moves it.
 * - The outer limit is 72 hours after discovery (R1v2 8.1, the only deadline the verified sources set). It is a limit,
 *   not a waiting period: a material or potentially material incident is to be notified immediately.
 * - At the limit, an incident with no recorded submission is overdue unless someone classified it not material before
 *   the limit. Reclassifying it not material after the limit passed does not erase the miss (`missedAt`).
 *   Unknown materiality is a gap: it asks for an urgent review and a call to CIMA (R1v2 8.2), and it can go overdue.
 */

/** When the clock started: the earlier of the original discovery time and the earliest correction. */
export function clockStart(discoveredAt: Date, correctedDiscoveredAt: Date | null): Date {
  return correctedDiscoveredAt && correctedDiscoveredAt < discoveredAt ? correctedDiscoveredAt : discoveredAt;
}

/** The outer limit for the first notification: 72 hours after the clock started (R1v2 8.1). */
export function notificationDeadline(discoveredAt: Date, correctedDiscoveredAt: Date | null = null): Date {
  return new Date(clockStart(discoveredAt, correctedDiscoveredAt).getTime() + CIMA_NOTIFICATION_SOURCE.initial.outerLimitHours * MS_PER_HOUR);
}

/** Whether the incident asks for an urgent review and a call to CIMA: its severity or its materiality is still unknown. */
export function needsUrgentReview(severity: IncidentSeverity, materiality: IncidentMateriality): boolean {
  return severity === CIMA_INCIDENT_SEVERITY.unknown || materiality === CIMA_INCIDENT_MATERIALITY.unknown;
}

export function isNotifiable(materiality: IncidentMateriality): boolean {
  return NOTIFIABLE_MATERIALITIES.includes(materiality);
}

/** Where an incident stands against the clock at `now`: `initialSentAt` is when the first notification was recorded as sent. */
export function notificationClock(
  {materiality, deadline, initialSentAt, missedAt = null}: {materiality: IncidentMateriality; deadline: Date; initialSentAt: Date | null; missedAt?: Date | null},
  now: Date,
): NotificationClock {
  if (initialSentAt) {
    return initialSentAt > deadline ? NOTIFICATION_CLOCK.sentLate : NOTIFICATION_CLOCK.sent;
  }
  if (missedAt) {
    return NOTIFICATION_CLOCK.overdue;
  }
  if (materiality === CIMA_INCIDENT_MATERIALITY.notMaterial) {
    return NOTIFICATION_CLOCK.notRequired;
  }
  if (now >= deadline) {
    return NOTIFICATION_CLOCK.overdue;
  }
  return isNotifiable(materiality) ? NOTIFICATION_CLOCK.notifyNow : NOTIFICATION_CLOCK.reviewUrgently;
}

/** Whole hours left before the deadline (0 once it has passed). */
export function hoursLeft(deadline: Date, now: Date): number {
  return Math.max(0, Math.floor((deadline.getTime() - now.getTime()) / MS_PER_HOUR));
}

/** A recovery check is resolved once it is done, or not applicable with a note saying why. */
export function isCheckResolved(status: IncidentCheckStatus, note: string | null): boolean {
  return status === CIMA_INCIDENT_CHECK_STATUS.done || (status === CIMA_INCIDENT_CHECK_STATUS.notApplicable && Boolean(note));
}
