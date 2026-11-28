import {describe, expect, it} from 'vitest';
import {HEALTH_DIMENSION, HEALTH_STATUS, NOTICE_CATEGORY, NOTICE_SEVERITY, SCORING_VERSION} from '@/lib/constants';
import {addDaysIso} from '@/lib/notice-alerts';
import type {Health} from '@/lib/ui/api-client';
import {scoreBasis} from '@/lib/ui/register-view';
import type {DependencyFacts} from './dependency-health';
import type {EnteredNoticeFacts} from './entered-health';
import {appHealth} from './health';

/** [36] Adversarial review: the licence and pricing dimensions built from what people entered. Pure, no database. */

const TODAY = '2026-11-28';

function cleanDependency(name: string): DependencyFacts {
  return {name, currentVersion: '2.4.9', latestVersion: '2.4.9', vulnerabilities: [], advisories: [], isDev: false, checkedAt: new Date('2026-11-27T06:00:00Z'), checkError: null};
}

const pricing = (effectiveOn: string | null, severity: EnteredNoticeFacts['severity'] = NOTICE_SEVERITY.high): EnteredNoticeFacts => ({
  category: NOTICE_CATEGORY.pricing,
  severity,
  title: 'Per-seat price rises 8% at renewal',
  effectiveOn,
});

describe('[36] adversarial: entered licence and pricing health', () => {
  it('ADV-1 v2: a pricing notice that takes effect sooner never costs fewer points than the same notice taking effect later', () => {
    const pointsFor = (effectiveOn: string | null) =>
      appHealth({dependencies: [cleanDependency('tally-ui')], hosting: [], today: TODAY, entered: [pricing(effectiveOn)]}, SCORING_VERSION.v2).dimensions[HEALTH_DIMENSION.pricing]!.deductions[0].points;

    const in75Days = pointsFor(addDaysIso(TODAY, 75));
    const in400Days = pointsFor(addDaysIso(TODAY, 400));
    const noDate = pointsFor(null);
    // Found: 6 (×0.5 "due within 90 days") for 75 days off, but 12 for a year off or no date at all.
    expect(in75Days, JSON.stringify({in75Days, in400Days, noDate})).toBeGreaterThanOrEqual(Math.max(in400Days, noDate));
  });

  it('ADV-2 a licence dimension with an undecided cancellation deadline 60 days off never reads healthy ("✓ OK")', () => {
    const health = appHealth({
      dependencies: [cleanDependency('tally-ui')],
      hosting: [],
      today: TODAY,
      deadline: {on: addDaysIso(TODAY, 60), severity: NOTICE_SEVERITY.low, isOverdue: false},
    });
    expect(health.dimensions[HEALTH_DIMENSION.licence]?.deductions).toHaveLength(1);
    expect(health.dimensions[HEALTH_DIMENSION.licence]?.status).not.toBe(HEALTH_STATUS.ok);
  });

  it('ADV-2b an open low-severity pricing notice a person entered never makes pricing read healthy ("✓ OK")', () => {
    const health = appHealth({dependencies: [cleanDependency('tally-ui')], hosting: [], today: TODAY, entered: [pricing('2027-01-01', NOTICE_SEVERITY.low)]});
    expect(health.dimensions[HEALTH_DIMENSION.pricing]?.status).not.toBe(HEALTH_STATUS.ok);
  });

  it('ADV-3 the score basis never calls licence or pricing a "check": their coverage is manual (AC4)', () => {
    const health = appHealth({dependencies: [cleanDependency('tally-ui')], hosting: [], today: TODAY, entered: [pricing('2027-01-01')]});
    const basis = scoreBasis(health as unknown as Health);
    // Found: "Based on dependencies and pricing (2 of 3 checks); hosting not checked yet. Licence is not monitored: nothing has been entered for it."
    expect(basis).not.toMatch(/pricing \(\d of \d checks\)/);
  });
});
