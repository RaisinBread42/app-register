import {describe, expect, it} from 'vitest';
import {ASSESSMENT_CYCLE_STATE, CONTROL_STATUS, READINESS_LEVEL} from '@/lib/constants';
import {anniversaryOf, cycleState, monthEndOf, nextDueOn} from './assessment-cycle';
import {readiness, readinessLevel} from './readiness';

/** [101] T06: the annual assessment's cycle from the approved schedule, and readiness as a colour. */

describe('[101] annual assessment cycle', () => {
  it('T06: the annual assessment recurs from the approved schedule: due on the first date, then each anniversary after the latest approved one', () => {
    expect(nextDueOn('2027-03-31', null)).toBe('2027-03-31');
    expect(nextDueOn('2027-03-31', '2027-03-31')).toBe('2028-03-31');
    expect(nextDueOn('2027-03-31', '2029-03-31')).toBe('2030-03-31');
    // A schedule moved later than the last approved assessment starts again from its own first date.
    expect(nextDueOn('2030-06-30', '2029-03-31')).toBe('2030-06-30');
    expect(cycleState('2027-03-31', '2027-01-15')).toBe(ASSESSMENT_CYCLE_STATE.scheduled);
    expect(cycleState('2027-03-31', '2027-03-01')).toBe(ASSESSMENT_CYCLE_STATE.dueSoon);
    expect(cycleState('2027-03-31', '2027-03-31')).toBe(ASSESSMENT_CYCLE_STATE.dueSoon);
    expect(cycleState('2027-03-31', '2027-04-01')).toBe(ASSESSMENT_CYCLE_STATE.overdue);
    expect(cycleState(null, '2027-04-01')).toBe(ASSESSMENT_CYCLE_STATE.notScheduled);
  });

  it('T06: an overdue assessment turns readiness red; a missing schedule or any gap is amber; green only when every applicable control is verified', () => {
    const allVerified = readiness([CONTROL_STATUS.verified, CONTROL_STATUS.notApplicable]);
    expect(readinessLevel(allVerified, ASSESSMENT_CYCLE_STATE.scheduled)).toBe(READINESS_LEVEL.green);
    expect(readinessLevel(allVerified, ASSESSMENT_CYCLE_STATE.overdue)).toBe(READINESS_LEVEL.red);
    expect(readinessLevel(allVerified, ASSESSMENT_CYCLE_STATE.notScheduled)).toBe(READINESS_LEVEL.amber);
    expect(readinessLevel(readiness([CONTROL_STATUS.verified, CONTROL_STATUS.pendingApplicability]), ASSESSMENT_CYCLE_STATE.scheduled)).toBe(READINESS_LEVEL.amber);
    expect(readinessLevel(readiness([CONTROL_STATUS.verified, CONTROL_STATUS.overdue]), ASSESSMENT_CYCLE_STATE.scheduled)).toBe(READINESS_LEVEL.red);
    expect(readinessLevel(readiness([CONTROL_STATUS.verified, CONTROL_STATUS.failed]), ASSESSMENT_CYCLE_STATE.dueSoon)).toBe(READINESS_LEVEL.red);
    // Unknown is a gap, never a pass: nothing applicable is amber, never green.
    expect(readinessLevel(readiness([CONTROL_STATUS.notApplicable]), ASSESSMENT_CYCLE_STATE.scheduled)).toBe(READINESS_LEVEL.amber);
  });

  it('edge: a schedule first due on 29 February is due on 28 February in a common year and on 29 February again in a leap year', () => {
    expect(anniversaryOf('2028-02-29', 1)).toBe('2029-02-28');
    expect(nextDueOn('2028-02-29', '2028-02-29')).toBe('2029-02-28');
    expect(nextDueOn('2028-02-29', '2031-02-28')).toBe('2032-02-29');
  });

  it('edge: the monthly board pack is due on the last day of the month, 29 February in a leap year', () => {
    expect(monthEndOf('2028-02-03')).toBe('2028-02-29');
    expect(monthEndOf('2027-02-28')).toBe('2027-02-28');
    expect(monthEndOf('2027-12-31')).toBe('2027-12-31');
  });
});
