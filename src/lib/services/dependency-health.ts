import {and, asc, eq, inArray, sql} from 'drizzle-orm';
import {
  ADVISORY_POINTS,
  ADVISORY_SEVERITY,
  ADVISORY_SOURCE,
  DEPENDENCY_CHECK_ERROR,
  DEPENDENCY_CHECK_SLICE,
  MONITORING_FOLLOW_UP_BUDGET_MS,
  MONITORING_SOURCE_ID,
  NEVER_DONE_TIME,
  HEALTH_DIMENSION,
  HEALTH_STATUS,
  MAJOR_BEHIND_POINTS,
  MATCH_CONFIDENCE,
  MINOR_BEHIND_POINTS,
  RANGE_VERSION_POINTS,
  VERSION_LAG,
  SCORE_CAUSE,
  type AdvisorySeverity,
  type DependencyCheckError,
  type HealthStatus,
  type ScoreCause,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {timeLeft} from '@/lib/source-read';
import {appDependencies, apps, type AppDependencyRow} from '@/lib/db/schema';
import type {Advisory} from './advisories';
import {activeAppsIn, assertActiveApp} from './app-scope';
import {affectingAdvisories, foundAdvisoryIds, loadDependencies, replaceAdvisories, type DependencyRecord, type KnownAdvisories} from './dependency-advisories';
import {checkIndirectPackages} from './indirect-health';
import {NotFoundError} from './errors';
import type {Deduction, Finding} from './health';
import {syncAppNoticesSafely, type ResolvedMatch} from './notices';
import {createPackageSources, isNpmPackageName, mapWithLimit, type CheckedAdvisory, type PackageSources} from './package-sources';
import {isExactVersion, isLocalVersion, versionLag} from './package-versions';
import {recordSourceOutcomes, type SourceOutcome} from './source-checks';

/**
 * Dependency monitoring: what the npm registry and OSV know about each
 * dependency, and the health deductions that follow from it.
 */

/** What scoring reads from a dependency. */
export type DependencyFacts = Pick<AppDependencyRow, 'name' | 'currentVersion' | 'latestVersion' | 'isDev' | 'checkedAt' | 'checkError'> &
  KnownAdvisories;

type MonitoringResults = Pick<AppDependencyRow, 'latestVersion' | 'checkedAt' | 'checkError'>;

/**
 * A dependency whose advisories have not been checked. Every write that changes
 * a dependency's name or version puts it back here and clears the advisories the
 * check found (`clearFoundAdvisories`): they were about another package or
 * version. (The latest version belongs to the name alone, so only a rename clears it.)
 */
export const UNCHECKED: Omit<MonitoringResults, 'latestVersion'> = {checkedAt: null, checkError: null};

/** What one refresh did. Every count is a number of dependencies, except `advisories`. */
export type RefreshSummary = {
  /** Dependencies a source was asked about (fewer than the app has when the check ran out of time). */
  checked: number;
  /** Not on the public npm registry (private, misspelt, or not an npm package). */
  notFound: number;
  /** A source gave no usable answer ([110] or none before the check ran out of time); the previous result was kept. */
  unavailable: number;
  /** [131] A version that is not exact: the registry answered, but OSV cannot be asked about a range. */
  invalidVersion: number;
  /** Advisories now known across the checked dependencies that count: [129] none a Not affected mark applies to. */
  advisories: number;
};

const SEVERITY_LABEL: Record<AdvisorySeverity, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  unknown: 'Unrated',
};

/** Severities that make a single dependency `critical` on their own. */
const URGENT_SEVERITIES: readonly AdvisorySeverity[] = [ADVISORY_SEVERITY.critical, ADVISORY_SEVERITY.high];

/**
 * Every advisory known for a dependency: what monitoring found, plus ids recorded
 * by hand that monitoring did not find (severity unknown). [129] A found advisory a
 * person marked Not affected for the version in use is left out, and so is an id
 * recorded by hand for it.
 */
export function knownAdvisories(dependency: DependencyFacts): Pick<Advisory, 'id' | 'severity' | 'summary'>[] {
  const monitored = affectingAdvisories(dependency);
  const found = foundAdvisoryIds(dependency);
  const byHand = dependency.vulnerabilities
    .filter((id) => !found.has(id.toUpperCase()))
    .map((id) => ({id, severity: ADVISORY_SEVERITY.unknown, summary: 'Recorded by hand'}));
  return [...monitored, ...byHand];
}

/**
 * The points an app loses for its dependencies, or null when there is nothing to
 * go on: it records none, or none of them has been checked yet.
 * - each known advisory: 10 critical, 5 high, 2 medium or unrated, 0 low;
 * - each runtime dependency a major version behind the latest: 3; a minor version behind: 1;
 * - each dependency whose version is a range or tag: 1, because its advisories cannot be checked.
 * Dev dependencies lose no points for being behind: an old build tool is not a production risk.
 * Every one is high confidence: it is about a package and version the app records.
 */
export function dependencyDeductions(dependencies: DependencyFacts[]): Finding[] | null {
  if (dependencies.every((dependency) => dependencyStatus(dependency) === HEALTH_STATUS.na)) {
    return null;
  }
  return dependencies.flatMap(deductionsFor).map((deduction) => ({...deduction, confidence: MATCH_CONFIDENCE.high, dueOn: null}));
}

function deductionsFor(dependency: DependencyFacts): Deduction[] {
  const dimension = HEALTH_DIMENSION.dependencies;
  const deductions: Deduction[] = knownAdvisories(dependency)
    .filter((advisory) => ADVISORY_POINTS[advisory.severity] > 0)
    .map((advisory) => ({
      dimension,
      label: `${SEVERITY_LABEL[advisory.severity]} advisory in ${dependency.name} ${dependency.currentVersion}`,
      detail: advisory.summary ? `${advisory.id} · ${advisory.summary}` : advisory.id,
      points: ADVISORY_POINTS[advisory.severity],
    }));

  const lag = dependency.isDev ? null : versionLag(dependency.currentVersion, dependency.latestVersion);
  if (lag) {
    deductions.push({
      dimension,
      label: `${dependency.name} is a ${lag} version behind`,
      detail: `${dependency.currentVersion} → ${dependency.latestVersion}`,
      points: lag === VERSION_LAG.major ? MAJOR_BEHIND_POINTS : MINOR_BEHIND_POINTS,
    });
  }
  if (isRange(dependency)) {
    deductions.push({
      dimension,
      label: `${dependency.name} ${dependency.currentVersion} is not an exact version`,
      detail: 'Advisories cannot be checked for a range; import package-lock.json for exact versions',
      points: RANGE_VERSION_POINTS,
    });
  }
  return deductions;
}

/**
 * A version that is a range: the registry answered and advisories cannot be checked.
 * When a later check fails the last reading is kept (stale), range deduction included.
 */
function isRange(dependency: DependencyFacts): boolean {
  // [132] A local folder is not a range: it is not checkable, and costs nothing.
  if (isLocalVersion(dependency.currentVersion)) {
    return false;
  }
  if (dependency.checkError === DEPENDENCY_CHECK_ERROR.invalidVersion) {
    return true;
  }
  return dependency.checkError === DEPENDENCY_CHECK_ERROR.unavailable && dependency.checkedAt !== null && !isExactVersion(dependency.currentVersion);
}

/**
 * One dependency's own status: `critical` with a critical or high advisory,
 * `attention` with anything else that costs points (a version that is a range
 * always does). Otherwise `ok`, but only once every source that can be asked
 * about this name and version answered (`checkedAt` is set); until then, and for
 * a package the registry does not know, `na`. A clean reading whose latest check
 * failed is `stale`.
 */
export function dependencyStatus(dependency: DependencyFacts): HealthStatus {
  if (knownAdvisories(dependency).some((advisory) => URGENT_SEVERITIES.includes(advisory.severity))) {
    return HEALTH_STATUS.critical;
  }
  if (deductionsFor(dependency).length > 0) {
    return HEALTH_STATUS.attention;
  }
  // [132] No source can answer for a local folder: unknown, never a pass.
  if (!dependency.checkedAt || isLocalVersion(dependency.currentVersion)) {
    return HEALTH_STATUS.na;
  }
  // The sources did not answer this time: the last good answer is kept, labelled stale, never ok (spec §8 check 23).
  return dependency.checkError === DEPENDENCY_CHECK_ERROR.unavailable ? HEALTH_STATUS.stale : HEALTH_STATUS.ok;
}

type CheckResult = {
  id: string;
  /** The name and version that were checked; the answer is only stored while the row still has them. */
  name: string;
  version: string;
  /** Null keeps the stored value: the registry does not know the package, or gave no usable answer. */
  latestVersion: string | null;
  /** Null keeps the stored advisories: the source gave no usable answer, or the version is not exact. */
  advisories: CheckedAdvisory[] | null;
  checkError: DependencyCheckError | null;
};

export type RefreshOptions = {
  sources?: PackageSources;
  /** Check only these dependency ids. */
  only?: string[];
  /** Stop asking the sources after this long; what was not checked by then is left as it was. */
  budgetMs?: number;
  /** [33] What the score history names as the cause (a dependency check unless said); null records nothing, for a run that records once at its end. */
  scoreCause?: ScoreCause | null;
};

/**
 * Looks up the latest version and known advisories of an app's dependencies
 * (all of them, or only the ids given) and stores the answers on each row.
 * One package failing never fails the refresh: it is marked with a check error.
 * An answer is dropped when the dependency's name or version changed meanwhile.
 */
export async function refreshDependencyHealth(
  db: AppDatabase,
  workspaceId: string,
  appId: string,
  options: RefreshOptions = {},
): Promise<RefreshSummary> {
  const {summary, outcomes} = await checkAppDependencies(db, workspaceId, appId, options);
  await recordSourceOutcomes(db, workspaceId, outcomes, new Date());
  return summary;
}

/**
 * [110] When a dependency was last tried, null when never, for the daily job's order. Every check writes the row, an
 * answer or why there was none (`toStore`), so once it has a result (a check time or a check error) its updated_at is
 * its last try. `checked_at` stays when the sources last answered, which is what people see: a package that never gets
 * a usable answer keeps an old one, and ordering by it would keep that package's app and workspace first for good.
 */
export const dependencyLastTried = sql`case when ${appDependencies.checkedAt} is null and ${appDependencies.checkError} is null then null else ${appDependencies.updatedAt} end`;

/**
 * What one app's check did, what the sources answered, the notice matches it closed ([131] null when the notice sync
 * failed), and [110] how many packages it ran out of time for. [131] `answered`: the name and version of each package
 * whose answer it stored (an answer is dropped when another write moved the package on meanwhile).
 */
type AppCheck = {summary: RefreshSummary; outcomes: SourceOutcome[]; resolved: ResolvedMatch[] | null; leftOut: number; answered: {name: string; version: string}[]};

/** Checks one app's dependencies and stores the answers; what the run learnt about each source is left to the caller to record. */
async function checkAppDependencies(db: AppDatabase, workspaceId: string, appId: string, options: RefreshOptions): Promise<AppCheck> {
  await assertActiveApp(db, workspaceId, appId);
  const filters = [eq(appDependencies.workspaceId, workspaceId), eq(appDependencies.appId, appId)];
  if (options.only) {
    filters.push(inArray(appDependencies.id, options.only));
  }
  // [110] Least recently tried first, never tried first, so a check cut short continues with what it did not reach.
  const rows = await db
    .select()
    .from(appDependencies)
    .where(and(...filters))
    .orderBy(sql`${dependencyLastTried} asc nulls first`, asc(appDependencies.name), asc(appDependencies.id));
  const outOfTime = options.budgetMs === undefined ? undefined : AbortSignal.timeout(options.budgetMs);
  const sources = options.sources ?? createPackageSources();
  const {results, outcomes, leftOut} = await checkInSlices(db, workspaceId, rows, sources, outOfTime);
  // [130] Then the indirect packages (OSV only), within the same time limit; a check of chosen ids is about direct ones.
  const indirect = options.only ? null : await checkIndirectPackages(db, workspaceId, appId, sources, outOfTime);
  const resolved = await syncAppNoticesSafely(db, workspaceId, appId, options.scoreCause === undefined ? SCORE_CAUSE.dependencyCheck : options.scoreCause, new Date());
  const stored = results.length > 0 ? await loadDependencies(db, and(eq(appDependencies.workspaceId, workspaceId), inArray(appDependencies.id, results.map((result) => result.id)))) : [];
  return {summary: summarize(results, stored), outcomes: [...outcomes, ...(indirect?.outcomes ?? [])], resolved, leftOut: leftOut + (indirect?.leftOut ?? 0), answered: results.map(({name, version}) => ({name, version}))};
}

/**
 * [110] Checks the rows a slice at a time (DEPENDENCY_CHECK_SLICE), npm then OSV, and stores each slice's answers before
 * the next starts, so a check cut short keeps every slice it finished. No slice starts once `outOfTime` has aborted; the
 * rows not reached count in `leftOut`, and go first next time (they are the least recently tried). [131] `results` are
 * the answers it stored: one dropped because the row moved on meanwhile checked nothing the app now has.
 */
async function checkInSlices(
  db: AppDatabase,
  workspaceId: string,
  rows: AppDependencyRow[],
  sources: PackageSources,
  outOfTime?: AbortSignal,
): Promise<{results: CheckResult[]; outcomes: SourceOutcome[]; leftOut: number}> {
  const done = {asked: [] as CheckResult[], results: [] as CheckResult[], outcomes: [] as SourceOutcome[], leftOut: 0};
  for (let start = 0; start < rows.length; start += DEPENDENCY_CHECK_SLICE) {
    if (outOfTime?.aborted) {
      done.leftOut += rows.length - start;
      break;
    }
    const slice = await checkPackages(rows.slice(start, start + DEPENDENCY_CHECK_SLICE), sources, outOfTime);
    const now = new Date();
    for (const result of slice.results) {
      if (await db.transaction((tx) => storeResult(tx, workspaceId, result, now))) {
        done.results.push(result);
      }
    }
    done.asked.push(...slice.results);
    done.outcomes.push(...slice.outcomes);
    done.leftOut += slice.leftOut;
  }
  return {results: done.results, outcomes: [...registryOutcome(done.asked), ...done.outcomes], leftOut: done.leftOut};
}

/**
 * Stores one answer, but only while the row still has the name and version that
 * were checked. The row stays locked until the advisories are replaced, so a
 * rename cannot slip in between and keep them. [131] Answers whether it stored.
 */
async function storeResult(tx: AppDatabase, workspaceId: string, result: CheckResult, now: Date): Promise<boolean> {
  const stillSame = await tx
    .update(appDependencies)
    .set(toStore(result, now))
    .where(
      and(
        eq(appDependencies.id, result.id),
        eq(appDependencies.name, result.name),
        eq(appDependencies.currentVersion, result.version),
      ),
    )
    .returning({id: appDependencies.id});
  if (stillSame.length > 0 && result.advisories !== null) {
    await replaceAdvisories(tx, {id: result.id, workspaceId}, ADVISORY_SOURCE.osv, result.advisories);
  }
  return stillSame.length > 0;
}

/**
 * The check that follows a write (import, add, edit). It gives up after
 * MONITORING_FOLLOW_UP_BUDGET_MS so the response is not held up; what was not
 * checked stays unchecked until the next refresh.
 */
export function checkAfterWrite(db: AppDatabase, workspaceId: string, appId: string, only?: string[]): Promise<RefreshSummary> {
  return refreshDependencyHealth(db, workspaceId, appId, {only, budgetMs: MONITORING_FOLLOW_UP_BUDGET_MS, scoreCause: SCORE_CAUSE.dependencyEdit});
}

/**
 * [85] The check after a production deploy report, as `checkAfterWrite`, answering the notice matches it closed: only
 * this check, once it has asked the sources about the deployed versions, can say a notice no longer applies.
 */
export async function checkAfterDeploy(db: AppDatabase, workspaceId: string, appId: string): Promise<ResolvedMatch[]> {
  const {outcomes, resolved} = await checkAppDependencies(db, workspaceId, appId, {budgetMs: MONITORING_FOLLOW_UP_BUDGET_MS, scoreCause: SCORE_CAUSE.dependencyEdit});
  await recordSourceOutcomes(db, workspaceId, outcomes, new Date());
  return resolved ?? [];
}

/**
 * [131] Check now's check, within the time it has left: as `refreshDependencyHealth`, answering the notice matches it
 * closed (null when the notices could not be updated) and how many packages it ran out of time for.
 */
export async function checkDependenciesNow(db: AppDatabase, workspaceId: string, appId: string, budgetMs: number): Promise<Omit<AppCheck, 'outcomes'>> {
  const {outcomes, ...check} = await checkAppDependencies(db, workspaceId, appId, {budgetMs});
  await recordSourceOutcomes(db, workspaceId, outcomes, new Date());
  return check;
}

/**
 * Refreshes every active app in the workspace, one app at a time. The daily job
 * calls this. An app archived while it runs is skipped. [110] Past the daily job
 * call's `deadline` no further app is checked, and within one no further package:
 * what was not checked keeps what it had, and `notRead` counts those apps. The app
 * tried least recently goes first (never tried first), so a call the deadline cut
 * short continues where it stopped.
 */
export async function refreshWorkspaceDependencyHealth(
  db: AppDatabase,
  workspaceId: string,
  sources: PackageSources = createPackageSources(),
  scoreCause: ScoreCause | null = SCORE_CAUSE.dependencyCheck,
  deadline?: Date,
): Promise<RefreshSummary & {apps: number; notRead: number}> {
  const stalest = sql`min(coalesce(${dependencyLastTried}, ${NEVER_DONE_TIME}))`;
  const withDependencies = await db
    .select({id: apps.id})
    .from(apps)
    .innerJoin(appDependencies, eq(appDependencies.appId, apps.id))
    .where(activeAppsIn(workspaceId))
    .groupBy(apps.id)
    .orderBy(sql`${stalest} asc`, asc(apps.createdAt), asc(apps.id));
  const total = {apps: 0, checked: 0, notFound: 0, unavailable: 0, invalidVersion: 0, advisories: 0, notRead: 0};
  const outcomes: SourceOutcome[] = [];
  for (const [index, app] of withDependencies.entries()) {
    const budgetMs = timeLeft(deadline);
    if (budgetMs === 0) {
      total.notRead += withDependencies.length - index;
      break;
    }
    const checked = await checkUnlessGone(db, workspaceId, app.id, {sources, scoreCause, budgetMs});
    if (checked) {
      const {summary} = checked;
      outcomes.push(...checked.outcomes);
      total.apps++;
      total.checked += summary.checked;
      total.notFound += summary.notFound;
      total.unavailable += summary.unavailable;
      total.invalidVersion += summary.invalidVersion;
      total.advisories += summary.advisories;
      total.notRead += checked.leftOut > 0 ? 1 : 0;
    }
  }
  // One record for the whole run: an app's failure is not wiped out by the next app's answer.
  await recordSourceOutcomes(db, workspaceId, outcomes, new Date());
  return total;
}

/** One app's check, or null when the app was archived since the list was read. */
async function checkUnlessGone(db: AppDatabase, workspaceId: string, appId: string, options: RefreshOptions): Promise<AppCheck | null> {
  try {
    return await checkAppDependencies(db, workspaceId, appId, options);
  } catch (error) {
    if (error instanceof NotFoundError) {
      return null;
    }
    throw error;
  }
}

/**
 * What to write for one result. `checkedAt` is only set when every source that can
 * be asked answered (for a range, only the registry can); when a source gave no
 * answer the earlier `checkedAt` stays, because the earlier answers are still about
 * this version, and the reading then shows as stale.
 */
function toStore(result: CheckResult, now: Date): Partial<MonitoringResults> {
  const answered = result.checkError === null || result.checkError === DEPENDENCY_CHECK_ERROR.invalidVersion;
  const checkedAt: Partial<MonitoringResults> = result.checkError === DEPENDENCY_CHECK_ERROR.unavailable ? {} : {checkedAt: answered ? now : null};
  return {
    checkError: result.checkError,
    ...checkedAt,
    ...(result.latestVersion === null ? {} : {latestVersion: result.latestVersion}),
  };
}

const registryFailed = (failed: number, asked: number) => `npm registry did not answer for ${failed} of ${asked} packages`;
const ADVISORIES_FAILED = 'OSV.dev did not answer';

/**
 * What the run learnt about the npm registry, once for the whole check. npm gave no usable answer for a package that
 * is `unavailable` with no latest version (one that OSV did not answer for has its latest version).
 */
function registryOutcome(results: CheckResult[]): SourceOutcome[] {
  const asked = results.filter((result) => isNpmPackageName(result.name));
  const failed = asked.filter((result) => result.checkError === DEPENDENCY_CHECK_ERROR.unavailable && result.latestVersion === null).length;
  return asked.length ? [{sourceId: MONITORING_SOURCE_ID.npmRegistry, error: failed > 0 ? registryFailed(failed, asked.length) : null}] : [];
}

/**
 * The results for every row that was checked, and what the run learnt about OSV
 * (the registry's is `registryOutcome`). Rows not reached before `outOfTime` aborts are left out.
 * [110] `leftOut` counts the rows not fully checked: those left out, and those OSV was not asked about in time.
 */
async function checkPackages(
  rows: AppDependencyRow[],
  sources: PackageSources,
  outOfTime?: AbortSignal,
): Promise<{results: CheckResult[]; outcomes: SourceOutcome[]; leftOut: number}> {
  const looked = await mapWithLimit(rows, (row) => checkRegistry(row, sources, outOfTime));
  const results = looked.filter((result) => result !== null);
  const outcomes: SourceOutcome[] = [];

  // Advisories only for packages the registry knows, and only at an exact version.
  const known = results.filter((result) => result.checkError === null);
  const exact = known.filter(({version}) => isExactVersion(version));
  for (const result of known.filter(({version}) => !isExactVersion(version))) {
    result.checkError = DEPENDENCY_CHECK_ERROR.invalidVersion;
  }
  const notReached = rows.length - results.length;
  if (exact.length === 0) {
    return {results, outcomes, leftOut: notReached};
  }
  try {
    outOfTime?.throwIfAborted();
    const advisories = await sources.advisories(exact.map(({name, version}) => ({name, version})), outOfTime);
    exact.forEach((result, index) => {
      result.advisories = advisories[index];
    });
    outcomes.push({sourceId: MONITORING_SOURCE_ID.osv, error: null});
  } catch {
    // No advisories: the earlier ones and `checkedAt` are kept, so an earlier reading shows as stale. [110] Out of time,
    // the packages npm answered are still written, so their try is recorded and the next check starts with the others;
    // OSV is not recorded as failed, since it was not asked in time.
    for (const result of exact) {
      result.checkError = DEPENDENCY_CHECK_ERROR.unavailable;
    }
    if (outOfTime?.aborted) {
      return {results, outcomes, leftOut: notReached + exact.length};
    }
    outcomes.push({sourceId: MONITORING_SOURCE_ID.osv, error: ADVISORIES_FAILED});
  }
  return {results, outcomes, leftOut: notReached};
}

/** What the registry says about one row, or null when there was no time left to ask. */
async function checkRegistry(row: AppDependencyRow, sources: PackageSources, outOfTime?: AbortSignal): Promise<CheckResult | null> {
  const result: CheckResult = {
    id: row.id,
    name: row.name,
    version: row.currentVersion,
    latestVersion: null,
    advisories: null,
    checkError: null,
  };
  if (!isNpmPackageName(row.name)) {
    return {...result, checkError: DEPENDENCY_CHECK_ERROR.notFound};
  }
  if (outOfTime?.aborted) {
    return null;
  }
  try {
    const latestVersion = await sources.latestVersion(row.name, outOfTime);
    return latestVersion === null ? {...result, checkError: DEPENDENCY_CHECK_ERROR.notFound} : {...result, latestVersion};
  } catch {
    return outOfTime?.aborted ? null : {...result, checkError: DEPENDENCY_CHECK_ERROR.unavailable};
  }
}

function summarize(results: CheckResult[], stored: DependencyRecord[]): RefreshSummary {
  const count = (error: DependencyCheckError) => results.filter((result) => result.checkError === error).length;
  return {
    checked: results.length,
    notFound: count(DEPENDENCY_CHECK_ERROR.notFound),
    unavailable: count(DEPENDENCY_CHECK_ERROR.unavailable),
    invalidVersion: count(DEPENDENCY_CHECK_ERROR.invalidVersion),
    advisories: results.reduce((total, result) => total + countingFound(result, stored), 0),
  };
}

/**
 * [129] How many advisories the check found on one package still count: those a Not affected mark applies to are left
 * out, as they are from its status, score and notices. An answer not stored (the package changed meanwhile) counts whole.
 */
function countingFound(result: CheckResult, stored: DependencyRecord[]): number {
  if (result.advisories === null) {
    return 0;
  }
  const row = stored.find((dependency) => dependency.id === result.id);
  return row && row.name === result.name && row.currentVersion === result.version ? affectingAdvisories(row).length : result.advisories.length;
}
