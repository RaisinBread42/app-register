import {CALENDAR_STATE, UPCOMING_DAYS, type CalendarKind, type CalendarState} from '@/lib/constants';
import {daysBetween} from '@/lib/contract-dates';
import {addDaysIso} from '@/lib/notice-alerts';

/**
 * [102] The CIMA calendar's date rules (spec F11, T11). Pure, so the server and the pages share them. Days are counted in
 * the task's own time zone: callers pass its `today` (todayIn).
 */

/** AC1: where a task stands on `today`. Overdue once its day is over; due soon within UPCOMING_DAYS; no date is a gap. */
export function calendarState(dueOn: string | null, today: string): CalendarState {
  if (dueOn === null) {
    return CALENDAR_STATE.noDate;
  }
  if (today > dueOn) {
    return CALENDAR_STATE.overdue;
  }
  return daysBetween(today, dueOn) <= UPCOMING_DAYS ? CALENDAR_STATE.dueSoon : CALENDAR_STATE.upcoming;
}

/**
 * T11: the reminder offsets whose day has come on `today`, smallest first (the first is the one to send; the others it
 * supersedes, so a missed run never sends a flood). None once the due day is over: an overdue task escalates instead.
 */
export function dueOffsets(dueOn: string, today: string, offsetDays: readonly number[]): number[] {
  if (today > dueOn) {
    return [];
  }
  return offsetDays.filter((days) => addDaysIso(dueOn, -days) <= today).sort((a, b) => a - b);
}

export type CalendarFilter = {kind?: CalendarKind | null; state?: CalendarState | null};

/** AC1: the items of one kind and one state; a filter left out keeps them all. */
export function filterCalendar<T extends {kind: CalendarKind; state: CalendarState}>(items: readonly T[], filter: CalendarFilter): T[] {
  return items.filter((item) => (!filter.kind || item.kind === filter.kind) && (!filter.state || item.state === filter.state));
}
