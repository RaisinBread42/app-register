import {describe, expect, it} from 'vitest';
import {cancellationDeadline, instantFromLocal, isDeadlinePassed, isTimeZone, todayIn} from './contract-dates';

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

  it('[100] a wall-clock time skipped by a clock change resolves to the hour after, and a repeated one to the earlier instant, in New York and London', () => {
    const at = (local: string, zone: string) => instantFromLocal(local, zone)?.toISOString();
    // New York springs forward at 02:00 on 8 Mar 2026: 02:30 does not exist and is 03:30 EDT.
    expect(at('2026-03-08T02:30', 'America/New_York')).toBe('2026-03-08T07:30:00.000Z');
    // It falls back at 02:00 on 1 Nov 2026: 01:30 happens twice; the first is 01:30 EDT.
    expect(at('2026-11-01T01:30', 'America/New_York')).toBe('2026-11-01T05:30:00.000Z');
    // London springs forward at 01:00 on 29 Mar 2026, and falls back at 02:00 on 25 Oct 2026.
    expect(at('2026-03-29T01:30', 'Europe/London')).toBe('2026-03-29T01:30:00.000Z');
    expect(at('2026-10-25T01:30', 'Europe/London')).toBe('2026-10-25T00:30:00.000Z');
    // An ordinary time, and dates that do not exist.
    expect(at('2026-12-01T10:00', 'America/Cayman')).toBe('2026-12-01T15:00:00.000Z');
    expect(at('2026-11-31T10:00', 'America/Cayman')).toBeUndefined();
    expect(at('2026-12-01T10:00Z', 'America/Cayman')).toBeUndefined();
  });
});
