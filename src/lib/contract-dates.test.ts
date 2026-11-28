import {describe, expect, it} from 'vitest';
import {cancellationDeadline, isDeadlinePassed, isTimeZone, todayIn} from './contract-dates';

/** [34] Date maths for cancellation deadlines: month ends, leap years, time zones, daylight saving. */
describe('contract dates', () => {
  const deadline = (renewalDate: string | null, noticePeriodDays: number | null, deadlineOverride: string | null = null) =>
    cancellationDeadline({renewalDate, noticePeriodDays, deadlineOverride});

  it('the cancellation deadline is the renewal date minus the notice period, across month ends and leap years', () => {
    expect(deadline('2027-03-31', 30)).toBe('2027-03-01');
    expect(deadline('2027-03-31', 31)).toBe('2027-02-28');
    expect(deadline('2028-03-31', 31)).toBe('2028-02-29');
    expect(deadline('2028-03-01', 1)).toBe('2028-02-29');
    expect(deadline('2027-01-15', 30)).toBe('2026-12-16');
    expect(deadline('2027-06-30', 0)).toBe('2027-06-30');
  });

  it('a date set by hand wins; with no renewal date or no notice period there is no worked-out deadline', () => {
    expect(deadline('2027-03-31', 30, '2027-02-15')).toBe('2027-02-15');
    expect(deadline(null, null, '2027-02-15')).toBe('2027-02-15');
    expect(deadline('2027-03-31', null)).toBeNull();
    expect(deadline(null, 30)).toBeNull();
  });

  it('a deadline passes at the end of its day in the contract\'s time zone, not in UTC', () => {
    const now = new Date('2027-03-01T23:30:00Z');
    expect(isDeadlinePassed('2027-03-01', 'UTC', now)).toBe(false);
    expect(isDeadlinePassed('2027-03-01', 'Europe/London', now)).toBe(false);
    // Already 2 March in Auckland (UTC+13), still 1 March in Los Angeles.
    expect(isDeadlinePassed('2027-03-01', 'Pacific/Auckland', now)).toBe(true);
    expect(isDeadlinePassed('2027-03-01', 'America/Los_Angeles', now)).toBe(false);
  });

  it('daylight-saving boundaries: the local date changes at local midnight on both sides of the clock change', () => {
    // New York springs forward on 8 March 2026 (UTC-5 → UTC-4).
    expect(todayIn('America/New_York', new Date('2026-03-08T04:30:00Z'))).toBe('2026-03-07');
    expect(todayIn('America/New_York', new Date('2026-03-08T05:30:00Z'))).toBe('2026-03-08');
    expect(todayIn('America/New_York', new Date('2026-11-01T03:59:00Z'))).toBe('2026-10-31');
    expect(todayIn('America/New_York', new Date('2026-11-01T04:30:00Z'))).toBe('2026-11-01');
    // London falls back on 25 October 2026 (UTC+1 → UTC): 23:30 UTC on the 24th is already the 25th locally.
    expect(todayIn('Europe/London', new Date('2026-10-24T23:30:00Z'))).toBe('2026-10-25');
    expect(isDeadlinePassed('2026-10-24', 'Europe/London', new Date('2026-10-24T23:30:00Z'))).toBe(true);
  });

  it('a notice period longer than the time left gives a deadline that has already passed', () => {
    const now = new Date('2026-11-28T12:00:00Z');
    const late = deadline('2026-12-08', 30)!;
    expect(late).toBe('2026-11-08');
    expect(isDeadlinePassed(late, 'UTC', now)).toBe(true);
  });

  it('only real time zones are accepted', () => {
    expect(['UTC', 'Europe/London', 'America/New_York', 'Asia/Kolkata'].every(isTimeZone)).toBe(true);
    expect(['Mars/Olympus', '', 'GMT+5', 'not a zone'].some(isTimeZone)).toBe(false);
  });
});
