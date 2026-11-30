import {describe, expect, it} from 'vitest';
import {HEALTH_DIMENSION, HEALTH_STATUS} from '@/lib/constants';
import type {AppDetail, Health} from './api-client';
import {allDeductions, checkTimes, checkTimesLine, coverageLine, coverageShort, healthWord, scoreBasis, scoreChange, timeAgo} from './register-view';

describe('application detail helpers', () => {
  it('lists every deduction biggest first, so the page can show the top three and the rest on request', () => {
    const health = {
      dimensions: {
        [HEALTH_DIMENSION.dependencies]: {deductions: [{label: 'a', points: 3}, {label: 'b', points: 10}]},
        [HEALTH_DIMENSION.hosting]: {deductions: [{label: 'c', points: 25}]},
        [HEALTH_DIMENSION.licence]: null,
        [HEALTH_DIMENSION.pricing]: null,
      },
    } as unknown as Health;
    expect(allDeductions(health).map((deduction) => deduction.points)).toEqual([25, 10, 3]);
  });

  it('last checked is shown per source; a hosting run that failed is not a check (it reads "check failed"), and nothing recorded reads "Not checked yet"', () => {
    const app = {
      dependencies: [{checkedAt: '2026-11-27T05:00:00Z'}, {checkedAt: null}],
      hosting: [{healthCheckedAt: '2026-11-28T05:17:00Z', healthError: 'AWS Health: timed out'}],
    } as unknown as AppDetail;
    expect(checkTimes(app)).toEqual({dependencies: '2026-11-27T05:00:00Z', hosting: null});
    expect(checkTimesLine(app)).toBe('Dependencies 27 Nov 2026 · Hosting check failed');
    expect(checkTimesLine({...app, hosting: [{healthCheckedAt: null, healthError: null}]} as unknown as AppDetail)).toBe('Dependencies 27 Nov 2026 · Hosting not checked yet');
    expect(checkTimesLine({dependencies: [], hosting: []} as unknown as AppDetail)).toBe('Not checked yet');
  });

  it('the score says what it covers: the checks behind it, the ones not checked yet, and those not monitored', () => {
    const health = {
      score: 95,
      dimensions: {
        [HEALTH_DIMENSION.dependencies]: {status: HEALTH_STATUS.ok, deductions: []},
        [HEALTH_DIMENSION.hosting]: {status: HEALTH_STATUS.na, deductions: []},
        [HEALTH_DIMENSION.licence]: null,
        [HEALTH_DIMENSION.pricing]: null,
      },
    } as unknown as Health;
    expect(scoreBasis(health)).toBe('Based on dependencies (1 of 2 checks); hosting not checked yet. Licence and pricing are not monitored: nothing has been entered for them.');
  });

  it('[32] coverage is shown beside the score; under v2 too little checked reads "Insufficient data" (v1 keeps "Not monitored"); the dry run shows each change', () => {
    const health = (score: number | null, checked: number, total: number, hasFailedCheck = false, scoringVersion = 'v2') =>
      ({score, status: 'na', staleSince: null, hasFailedCheck, coverage: {checked, total}, scoringVersion, dimensions: {}}) as unknown as Health;
    expect(coverageLine(health(100, 3, 4))).toBe('Coverage: 3 of 4 monitorable items have a reading');
    expect(coverageLine(health(100, 1, 1))).toBe('Coverage: 1 of 1 monitorable item has a reading');
    expect(coverageLine(health(null, 0, 0))).toBeNull();
    expect(healthWord(health(null, 1, 3))).toBe('Insufficient data');
    expect(healthWord(health(null, 1, 3, false, 'v1'))).toBe('Not monitored');
    expect(coverageShort(health(90, 1, 3))).toBe('1 of 3 checked');
    expect(healthWord(health(null, 0, 0))).toBe('Not monitored');
    expect(healthWord(health(null, 0, 2, true))).toBe('Check failed');
    expect([scoreChange(97, 95), scoreChange(90, 93), scoreChange(100, 100), scoreChange(100, null)]).toEqual(['−2', '+3', 'No change', '—']);
  });

  it('[77] times read as the mockups say them: just now, minutes, hours, yesterday, days, then the date', () => {
    const now = new Date('2026-11-30T12:00:00Z');
    expect(timeAgo('2026-11-30T11:59:40Z', now)).toBe('just now');
    expect(timeAgo('2026-11-30T11:56:00Z', now)).toBe('4 min ago');
    expect(timeAgo('2026-11-30T10:00:00Z', now)).toBe('2 h ago');
    expect(timeAgo('2026-11-29T10:00:00Z', now)).toBe('yesterday');
    expect(timeAgo('2026-11-26T10:00:00Z', now)).toBe('4 days ago');
    expect(timeAgo('2026-11-01T10:00:00Z', now)).toBe('1 Nov 2026');
  });
});
