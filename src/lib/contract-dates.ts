import {DEFAULT_CONTRACT_TIME_ZONE} from '@/lib/constants';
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

/** Today's date in a time zone (YYYY-MM-DD). */
export function todayIn(timeZone: string, now: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {timeZone, year: 'numeric', month: '2-digit', day: '2-digit'}).formatToParts(now);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** A deadline has passed once its whole day is over in the contract's time zone. */
export function isDeadlinePassed(deadline: string, timeZone: string, now: Date): boolean {
  return todayIn(timeZone, now) > deadline;
}

/** Whether a name is a time zone the runtime knows (IANA, e.g. "Europe/London"), or UTC. */
export function isTimeZone(name: string): boolean {
  if (name === DEFAULT_CONTRACT_TIME_ZONE) {
    return true;
  }
  try {
    new Intl.DateTimeFormat('en-CA', {timeZone: name});
    return name.includes('/');
  } catch {
    return false;
  }
}

/** Every time zone the runtime knows, for the contract form; UTC first. */
export function timeZones(): string[] {
  return [DEFAULT_CONTRACT_TIME_ZONE, ...Intl.supportedValuesOf('timeZone').filter((zone) => zone !== DEFAULT_CONTRACT_TIME_ZONE)];
}
