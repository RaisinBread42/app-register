import {
  APP_ENVIRONMENT,
  SCORING_CONFIDENCE_FACTOR,
  SCORING_CRITICALITY_FACTOR,
  SCORING_DEADLINE_FACTOR,
  SCORING_NON_PRODUCTION_FACTOR,
  type AppCriticality,
  type AppEnvironment,
} from '@/lib/constants';
import {addDaysIso} from '@/lib/notice-alerts';
import type {Deduction, Finding} from './health';

/**
 * [32] Scoring v2 (docs/product/scoring.md): each finding keeps its v1 points as the
 * severity base, then counts more or less for this app. Factors are kept apart and
 * named in the deduction's detail, so every point can be explained:
 * - business criticality (not set counts as medium);
 * - production exposure (an app recorded only outside production counts half);
 * - time to deadline (an end of support still ahead counts more the closer it is);
 * - confidence (a provider-wide notice never lowers the score).
 * A finding that counts at all costs at least 1 point, so rounding never turns known risk into healthy.
 * Exploitability is not weighed yet: no connected source says whether a flaw is exploited.
 */

/** What v2 knows about the app itself. Unknown values count in full, never as safer. */
export type AppContext = {criticality: AppCriticality | null; environments: AppEnvironment[]};

type Factor = {label: string; value: number};

const NON_PRODUCTION: AppEnvironment[] = [APP_ENVIRONMENT.staging, APP_ENVIRONMENT.development];

/** One finding's points for this app, with the factors that changed them named in the detail. */
export function weigh(finding: Finding, app: AppContext, today: string): Deduction {
  const factors = [criticality(app), exposure(app), deadline(finding, today), confidence(finding)].filter((factor) => factor.value !== 1);
  const weight = factors.reduce((total, factor) => total * factor.value, 1);
  const points = weight === 0 ? 0 : Math.max(1, Math.round(finding.points * weight));
  const working = factors.length ? `Base ${finding.points} × ${factors.map((factor) => `${factor.label} ${factor.value}`).join(' × ')} = ${points}` : `Base ${finding.points}`;
  return {dimension: finding.dimension, label: finding.label, detail: `${finding.detail} · ${working}`, points};
}

function criticality(app: AppContext): Factor {
  return app.criticality ? {label: `${app.criticality} criticality`, value: SCORING_CRITICALITY_FACTOR[app.criticality]} : {label: 'criticality not set', value: 1};
}

/** Halved only when every environment recorded is a known non-production one; "other" is unknown and counts in full. */
function exposure(app: AppContext): Factor {
  const isOutsideProductionOnly = app.environments.length > 0 && app.environments.every((environment) => NON_PRODUCTION.includes(environment));
  return isOutsideProductionOnly ? {label: 'not in production', value: SCORING_NON_PRODUCTION_FACTOR} : {label: 'in production', value: 1};
}

/** Only a date still ahead is weighed; one already past counts in full. */
function deadline(finding: Finding, today: string): Factor {
  if (!finding.dueOn || finding.dueOn < today) {
    return {label: 'no deadline ahead', value: 1};
  }
  const window = SCORING_DEADLINE_FACTOR.find(({withinDays}) => finding.dueOn! <= addDaysIso(today, withinDays));
  return window ? {label: `due within ${window.withinDays} days`, value: window.factor} : {label: 'deadline far off', value: 1};
}

function confidence(finding: Finding): Factor {
  return {label: `${finding.confidence} confidence`, value: SCORING_CONFIDENCE_FACTOR[finding.confidence]};
}
