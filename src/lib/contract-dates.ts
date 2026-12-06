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

/** [100] Date and time parts of an instant in a zone, on a 24-hour clock. */
const DATE_TIME_PARTS: Intl.DateTimeFormatOptions = {...DATE_PARTS, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'};

/** [100] An instant as a wall-clock date and time in a time zone: `YYYY-MM-DDTHH:mm`. */
export function localDateTimeIn(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {...DATE_TIME_PARTS, timeZone}).formatToParts(instant);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`;
}

/** How far a zone's wall clock is ahead of UTC at an instant, in milliseconds. */
function zoneOffsetMs(instant: Date, timeZone: string): number {
  const wall = Date.parse(`${localDateTimeIn(instant, timeZone)}:00Z`);
  return wall - Math.floor(instant.getTime() / 60_000) * 60_000;
}

const LOCAL_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** Half a day: far enough either side of a time to read the zone's offset before and after a clock change. */
const HALF_DAY_MS = 43_200_000;

/**
 * [100] The instant a wall-clock date and time (`YYYY-MM-DDTHH:mm`) names in a time zone: "1 Dec at 10:00 Cayman time"
 * is 15:00 UTC. Across a clock change, a time the clock skipped resolves to the hour after (02:30 on the morning New
 * York springs forward is 03:30), and a time it repeats resolves to the earlier of the two instants. Null for anything
 * that is not a real date and time.
 */
export function instantFromLocal(local: string, timeZone: string): Date | null {
  const match = LOCAL_DATE_TIME.exec(local);
  if (!match) {
    return null;
  }
  const asUtc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]));
  if (Number.isNaN(asUtc) || new Date(asUtc).toISOString().slice(0, 16) !== local) {
    return null;
  }
  const offsetBefore = zoneOffsetMs(new Date(asUtc - HALF_DAY_MS), timeZone);
  const offsetAfter = zoneOffsetMs(new Date(asUtc + HALF_DAY_MS), timeZone);
  const matching = [asUtc - offsetBefore, asUtc - offsetAfter].filter((candidate) => localDateTimeIn(new Date(candidate), timeZone) === local);
  return new Date(matching.length > 0 ? Math.min(...matching) : asUtc - offsetBefore);
}
