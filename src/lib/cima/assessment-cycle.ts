import {ASSESSMENT_CYCLE_STATE, UPCOMING_DAYS, type AssessmentCycleState} from '@/lib/constants';
import {daysBetween} from '@/lib/contract-dates';

/**
 * [101] The annual self-assessment's cycle (spec F06, T06, T11; R2 5.3 is the annual baseline). An approved schedule
 * names the first due date; each later assessment is due on its anniversary. Pure, so the server and the pages share it.
 */

const pad = (value: number, width = 2) => String(value).padStart(width, '0');

/** The anniversary `years` after `firstDueOn`. 29 February falls on 28 February in a common year: the last valid day (T11). */
export function anniversaryOf(firstDueOn: string, years: number): string {
  const [year, month, day] = firstDueOn.split('-').map(Number);
  const target = year + years;
  const lastDay = new Date(Date.UTC(target, month, 0)).getUTCDate();
  return `${pad(target, 4)}-${pad(month)}-${pad(Math.min(day, lastDay))}`;
}

/**
 * T06: when the next assessment is due. The schedule's first due date until one is approved; then the first anniversary
 * after the latest approved one's due date. Always counted from the first due date, so a 29 February returns in a leap year.
 */
export function nextDueOn(firstDueOn: string, latestApprovedDueOn: string | null): string {
  if (latestApprovedDueOn === null || latestApprovedDueOn < firstDueOn) {
    return firstDueOn;
  }
  let years = Math.max(0, Number(latestApprovedDueOn.slice(0, 4)) - Number(firstDueOn.slice(0, 4)));
  while (anniversaryOf(firstDueOn, years) <= latestApprovedDueOn) {
    years += 1;
  }
  return anniversaryOf(firstDueOn, years);
}

/** Where the entity stands on `today`: no schedule is a gap; overdue once the due day is over; due soon within UPCOMING_DAYS. */
export function cycleState(dueOn: string | null, today: string): AssessmentCycleState {
  if (dueOn === null) {
    return ASSESSMENT_CYCLE_STATE.notScheduled;
  }
  if (today > dueOn) {
    return ASSESSMENT_CYCLE_STATE.overdue;
  }
  return daysBetween(today, dueOn) <= UPCOMING_DAYS ? ASSESSMENT_CYCLE_STATE.dueSoon : ASSESSMENT_CYCLE_STATE.scheduled;
}

/** AC4: the monthly board pack (a product default, not a CIMA filing) is due on the last day of `today`'s month. */
export function monthEndOf(today: string): string {
  const [year, month] = today.split('-').map(Number);
  return `${pad(year, 4)}-${pad(month)}-${pad(new Date(Date.UTC(year, month, 0)).getUTCDate())}`;
}
