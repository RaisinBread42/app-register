import {describe, expect, it} from 'vitest';
import {anniversaryOf, monthEndOf, nextDueOn} from './assessment-cycle';

/** [101] The annual assessment's cycle (T06 and T11). The rules themselves are tested through the routes in src/app/api/cima-assessments.test.ts. */

describe('[101] annual assessment cycle', () => {
  it('T06, T11 edge: an annual schedule first due on 29 February recurs on 28 February in a common year and on 29 February again in a leap year (the last-valid-day policy), and the monthly board pack falls due on 29 February in a leap year', () => {
    expect(anniversaryOf('2028-02-29', 1)).toBe('2029-02-28');
    expect(nextDueOn('2028-02-29', '2028-02-29')).toBe('2029-02-28');
    expect(nextDueOn('2028-02-29', '2031-02-28')).toBe('2032-02-29');
    expect([monthEndOf('2028-02-03'), monthEndOf('2027-02-28'), monthEndOf('2027-12-31')]).toEqual(['2028-02-29', '2027-02-28', '2027-12-31']);
  });
});
