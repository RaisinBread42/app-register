import {DEFAULT_CONTRACT_TIME_ZONE, MS_PER_DAY} from '@/lib/constants';
import {addDaysIso} from '@/lib/notice-alerts';

/**
 * [34] Contract date maths (Journey D). Dates are calendar days (YYYY-MM-DD): taking
 * days off one is plain calendar arithmetic, so month ends, leap years and daylight
 * saving never shift it. The time zone decides only *when* a date has passed: at the
 * end of that day in the contract's zone, not in UTC. Pure, so it runs in the browser
 * and the server alike.
 */

export type ContractDates = {renewalDate: string | null; noticePeriodDays: number | null; deadlineOverride: string | null};

/** The cancellation deadline: a date set by hand, else the renewal date minus the notice period, else none. */
export function cancellationDeadline({renewalDate, noticePeriodDays, deadlineOverride}: ContractDates): string | null {
  if (deadlineOverride) {
    return deadlineOverride;
  }
  return renewalDate && noticePeriodDays !== null ? addDaysIso(renewalDate, -noticePeriodDays) : null;
}

/** Whole days from one calendar date to another (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_PER_DAY);
}

/** The parts of a calendar date in a zone; formatToParts gives them apart, whatever the locale's order. */
const DATE_PARTS: Intl.DateTimeFormatOptions = {year: 'numeric', month: '2-digit', day: '2-digit'};

/** Today's date in a time zone (YYYY-MM-DD). */
export function todayIn(timeZone: string, now: Date): string {
  const parts = new Intl.DateTimeFormat(undefined, {...DATE_PARTS, timeZone}).formatToParts(now);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** A deadline has passed once its whole day is over in the contract's time zone. */
export function isDeadlinePassed(deadline: string, timeZone: string, now: Date): boolean {
  return todayIn(timeZone, now) > deadline;
}

/**
 * The time zone a name means, as the contract form lists it: any case or alias the
 * runtime knows resolves to its canonical name ("europe/london" → "Europe/London",
 * "US/Pacific" → "America/Los_Angeles"); null for anything else.
 */
export function canonicalTimeZone(name: string): string | null {
  try {
    const zone = new Intl.DateTimeFormat(undefined, {timeZone: name.trim()}).resolvedOptions().timeZone;
    return timeZones().includes(zone) ? zone : null;
  } catch {
    return null;
  }
}

/** Whether a name is a time zone the contract form can take (see canonicalTimeZone). */
export function isTimeZone(name: string): boolean {
  return canonicalTimeZone(name) !== null;
}

/** Every time zone the runtime knows, for the contract form; UTC first. */
export function timeZones(): string[] {
  return [DEFAULT_CONTRACT_TIME_ZONE, ...Intl.supportedValuesOf('timeZone').filter((zone) => zone !== DEFAULT_CONTRACT_TIME_ZONE)];
}
