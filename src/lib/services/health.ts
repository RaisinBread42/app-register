import {
  DEFAULT_SCORING_VERSION,
  DEPENDENCY_CHECK_ERROR,
  ENTERED_NOTICE_DIMENSION,
  HEALTH_ATTENTION_BELOW,
  HEALTH_CRITICAL_BELOW,
  HEALTH_DIMENSION,
  HEALTH_DIMENSIONS,
  HEALTH_MAX_SCORE,
  HEALTH_STATUS,
  SCORING_MIN_COVERAGE_PERCENT,
  SCORING_VERSION,
  type HealthDimension,
  type HealthStatus,
  type MatchConfidence,
  type ScoringVersion,
} from '@/lib/constants';
import {dependencyDeductions, dependencyStatus, type DependencyFacts} from './dependency-health';
import {indirectDeductions, type IndirectFacts} from './indirect-health';
import type {IndirectReadings} from './indirect-packages';
import {enteredFindings, type DeadlineFacts, type EnteredNoticeFacts} from './entered-health';
import {hostingDeductions, hostingStatus, isMonitored, type HostingFacts} from './hosting-health';
import {isNpmPackageName} from './package-sources';
import {weigh, type AppContext} from './scoring-v2';

/**
 * An app's health score: start at 100 and take off the points of every
 * deduction, never going below 0. Below 80 is `critical`, below 95 is
 * `attention`, otherwise `ok`.
 *
 * Each dimension (dependencies, hosting, licence, pricing) reports its own
 * deductions through one line in REPORTERS. A reporter that answers `undefined` is
 * not monitored for the app and shows as `null` (licence and pricing with nothing
 * entered, [36]); one that answers `null` has nothing recorded to check (`na`).
 * Both leave the score alone.
 *
 * That is scoring v1, the default. v2 ([32], docs/product/scoring.md) weighs each
 * finding for the app (scoring-v2.ts) and shows "Insufficient data" below the
 * coverage threshold. A workspace setting picks the version.
 */

/** One reason an app lost points. `points` is a positive number of points taken off. */
export type Deduction = {dimension: HealthDimension; label: string; detail: string; points: number};

/** A deduction as a reporter finds it, with what v2 weighs it by: how sure we are it affects the app, and its date if one is ahead. */
export type Finding = Deduction & {confidence: MatchConfidence; dueOn: string | null};

/** How many of the app's monitorable items (npm dependencies, monitored hosting rows) have a reading. */
export type Coverage = {checked: number; total: number};

export type DimensionHealth = {status: HealthStatus; deductions: Deduction[]};

export type AppHealth = {
  /** 0–100, or null when no dimension has anything to check. */
  score: number | null;
  /**
   * `stale` when a source behind an otherwise clean score failed on its latest check
   * (the score is the last good reading, never green). A critical or attention score
   * keeps its status; `staleSince` says it is out of date too.
   */
  status: HealthStatus;
  dimensions: Record<HealthDimension, DimensionHealth | null>;
  /** [31] When the oldest reading still shown was taken, if a later check of its source failed; else null. */
  staleSince: string | null;
  /** True when a check of any source failed on its latest attempt, even with no good reading before it. */
  hasFailedCheck: boolean;
  /** [32] The scoring that produced the score, and the coverage shown beside it. */
  scoringVersion: ScoringVersion;
  coverage: Coverage;
};

/**
 * What the reporters read about one app. A new dimension adds its own field here. `today` is a UTC date (YYYY-MM-DD).
 * `app` (criticality, environments) only changes v2; left out, both count in full.
 * `entered` and `deadline` ([36]) are the licensing and pricing notices a person entered and the contract deadline; left out, none.
 */
export type HealthFacts = {
  dependencies: DependencyFacts[];
  /** [130] The indirect packages a counted advisory makes count (`countedIndirectPackages`); left out, none. */
  indirect?: IndirectFacts[];
  /** [130] How many indirect packages there are and what OSV answered for them (`indirectReadingsByApp`); left out, none. */
  indirectReadings?: IndirectReadings;
  hosting: HostingFacts[];
  today: string;
  app?: AppContext;
  entered?: EnteredNoticeFacts[];
  deadline?: DeadlineFacts | null;
};

/** An app's findings for one dimension; null when the app records nothing for it to check, undefined when it is not monitored. */
type Reporter = (facts: HealthFacts) => Finding[] | null | undefined;

const UNKNOWN_APP: AppContext = {criticality: null, environments: []};

/** [36] The dimensions no source checks: they count only what people entered. */
const ENTERED_DIMENSIONS: readonly HealthDimension[] = Object.values(ENTERED_NOTICE_DIMENSION);

/** When a dimension's oldest reading still shown was taken, if a later check of its source failed. */
const STALE_SINCE: Partial<Record<HealthDimension, (facts: HealthFacts) => Date | null>> = {
  [HEALTH_DIMENSION.dependencies]: (facts) =>
    oldest([
      ...facts.dependencies.filter((dependency) => dependency.checkError === DEPENDENCY_CHECK_ERROR.unavailable).map((dependency) => dependency.checkedAt),
      facts.indirectReadings?.failedSince ?? null,
    ]),
  [HEALTH_DIMENSION.hosting]: (facts) => oldest(facts.hosting.filter((row) => row.healthError !== null).map((row) => row.lastGoodCheckAt)),
};

function oldest(times: (Date | null)[]): Date | null {
  // A stored time that is not a real moment (infinity, garbage) is ignored, never a crash.
  const known = times.filter((time): time is Date => time !== null).map((time) => time.getTime()).filter(Number.isFinite);
  return known.length ? new Date(Math.min(...known)) : null;
}

/** One reporter per dimension. */
const REPORTERS: Record<HealthDimension, Reporter> = {
  [HEALTH_DIMENSION.dependencies]: (facts) => withIndirect(dependencyDeductions(facts.dependencies), indirectDeductions(facts.indirect ?? [], facts.dependencies)),
  [HEALTH_DIMENSION.hosting]: (facts) => hostingDeductions(facts.hosting, facts.today),
  [HEALTH_DIMENSION.licence]: (facts) => enteredFindings(HEALTH_DIMENSION.licence, facts.entered ?? [], facts.deadline ?? null),
  [HEALTH_DIMENSION.pricing]: (facts) => enteredFindings(HEALTH_DIMENSION.pricing, facts.entered ?? [], null),
};

/** [130] Direct findings plus the indirect ones: an app with nothing direct to go on still loses points for a known indirect risk. */
function withIndirect(direct: Finding[] | null, indirect: Finding[]): Finding[] | null {
  return direct === null && indirect.length === 0 ? null : [...(direct ?? []), ...indirect];
}

export function computeHealth(deductions: Deduction[]): {score: number; status: HealthStatus} {
  const lost = deductions.reduce((total, deduction) => total + deduction.points, 0);
  const score = Math.max(0, HEALTH_MAX_SCORE - lost);
  return {score, status: statusForScore(score)};
}

export function statusForScore(score: number): HealthStatus {
  if (score < HEALTH_CRITICAL_BELOW) {
    return HEALTH_STATUS.critical;
  }
  return score < HEALTH_ATTENTION_BELOW ? HEALTH_STATUS.attention : HEALTH_STATUS.ok;
}

/** The same facts and version always give the same health (spec §8 check 20). */
export function appHealth(facts: HealthFacts, version: ScoringVersion = DEFAULT_SCORING_VERSION): AppHealth {
  const dimensions = {} as AppHealth['dimensions'];
  const all: Deduction[] = [];
  const staleTimes: Date[] = [];
  let isChecked = false;
  let isSourceChecked = false;
  // v2 keeps a finding that weighs 0 (a provider-wide notice) in the list, so its rationale is still shown.
  const score = (findings: Finding[]): Deduction[] =>
    version === SCORING_VERSION.v2 ? findings.map((finding) => weigh(finding, facts.app ?? UNKNOWN_APP, facts.today)) : findings.map(toDeduction);

  for (const dimension of HEALTH_DIMENSIONS) {
    const findings = REPORTERS[dimension](facts);
    const deductions = findings ? score(findings) : findings;
    const staleSince = STALE_SINCE[dimension]?.(facts) ?? null;
    if (deductions === undefined) {
      dimensions[dimension] = null;
    } else if (deductions === null) {
      dimensions[dimension] = {status: HEALTH_STATUS.na, deductions: []};
    } else {
      const worstFirst = [...deductions].sort((a, b) => b.points - a.points);
      dimensions[dimension] = {status: dimensionStatus(dimension, worstFirst, staleSince), deductions: worstFirst};
      all.push(...worstFirst);
      isChecked = true;
      isSourceChecked ||= !ENTERED_DIMENSIONS.includes(dimension);
      if (staleSince) staleTimes.push(staleSince);
    }
  }
  const staleSince = oldest(staleTimes);
  const hasFailedCheck =
    facts.dependencies.some((dependency) => dependency.checkError === DEPENDENCY_CHECK_ERROR.unavailable) ||
    (facts.indirectReadings?.failed ?? 0) > 0 ||
    facts.hosting.some((row) => row.healthError !== null);
  const covered = coverage(facts);
  const known = {dimensions, hasFailedCheck, scoringVersion: version, coverage: covered};
  if (!isChecked) {
    return {score: null, status: HEALTH_STATUS.na, staleSince: null, ...known};
  }
  const health = computeHealth(all);
  const status = staleUnlessWorse(health.status, staleSince);
  // [36] Licence and pricing count only what people entered: on their own they can show known risk, never call an app healthy.
  if (!isSourceChecked && status === HEALTH_STATUS.ok) {
    return {score: null, status: HEALTH_STATUS.na, staleSince: null, ...known};
  }
  // v2: too little checked to call an app healthy, so no score ("Insufficient data"). Known findings that
  // already make it critical or needing attention still show: unknown is never healthy, and known risk is never hidden.
  if (version === SCORING_VERSION.v2 && !isCoverageEnough(covered) && (status === HEALTH_STATUS.ok || status === HEALTH_STATUS.stale)) {
    return {score: null, status: HEALTH_STATUS.na, staleSince: null, ...known};
  }
  return {...health, status, staleSince: staleSince?.toISOString() ?? null, ...known};
}

/**
 * Items with a reading (current or stale) out of those a source can check; unknown never counts as covered.
 * A package the registry does not know (a private one) cannot be checked, so it is not counted; a version
 * that is a range is counted but never covered, since its advisories cannot be checked. [130] Indirect packages count
 * too: one OSV has not answered for yet is not covered.
 */
export function coverage(facts: HealthFacts): Coverage {
  const dependencies = facts.dependencies.filter((dependency) => isNpmPackageName(dependency.name) && dependency.checkError !== DEPENDENCY_CHECK_ERROR.notFound);
  const hosting = facts.hosting.filter(isMonitored);
  const hasReading = (dependency: DependencyFacts) => dependencyStatus(dependency) !== HEALTH_STATUS.na && dependency.checkError !== DEPENDENCY_CHECK_ERROR.invalidVersion;
  const indirect = facts.indirectReadings ?? {withReading: 0, count: 0};
  return {
    checked: dependencies.filter(hasReading).length + indirect.withReading + hosting.filter((row) => hostingStatus(row, facts.today) !== HEALTH_STATUS.na).length,
    total: dependencies.length + indirect.count + hosting.length,
  };
}

function isCoverageEnough({checked, total}: Coverage): boolean {
  return total > 0 && checked * 100 >= total * SCORING_MIN_COVERAGE_PERCENT;
}

function toDeduction({dimension, label, detail, points}: Finding): Deduction {
  return {dimension, label, detail, points};
}

/**
 * A dimension's status from its own points. [36] Licence and pricing exist only when something
 * was entered or a deadline is near, so with a finding open they never read healthy.
 */
function dimensionStatus(dimension: HealthDimension, deductions: Deduction[], staleSince: Date | null): HealthStatus {
  const status = staleUnlessWorse(computeHealth(deductions).status, staleSince);
  return ENTERED_DIMENSIONS.includes(dimension) && status === HEALTH_STATUS.ok ? HEALTH_STATUS.attention : status;
}

/** A clean reading whose source then failed reads `stale`, never ok; a worse one keeps its red or amber. */
function staleUnlessWorse(status: HealthStatus, staleSince: Date | null): HealthStatus {
  return staleSince && status === HEALTH_STATUS.ok ? HEALTH_STATUS.stale : status;
}
