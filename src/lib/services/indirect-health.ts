import {and, asc, eq, inArray, sql} from 'drizzle-orm';
import {
  ADVISORY_POINTS,
  ADVISORY_SEVERITY,
  DEPENDENCY_CHECK_ERROR,
  HEALTH_DIMENSION,
  INDIRECT_CHECK_SLICE,
  MATCH_CONFIDENCE,
  MONITORING_SOURCE_ID,
  type AdvisorySeverity,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {appIndirectPackages} from '@/lib/db/schema';
import type {Finding} from './health';
import {affectingAdvisories, foundAdvisoryIds, type KnownAdvisories} from './dependency-advisories';
import {chunks, isCountedAdvisory, replaceIndirectAdvisories, type IndirectAdvisory, type IndirectPackageRecord} from './indirect-packages';
import type {PackageSources} from './package-sources';
import {isExactVersion} from './package-versions';
import type {SourceOutcome} from './source-checks';

/**
 * [130] The check of an app's indirect packages: OSV only, in slices of INDIRECT_CHECK_SLICE (a few batch calls each),
 * least recently tried first, inside the same time limit as the direct packages' check. No npm "latest" and no version
 * lag: an indirect package's version is its direct package's choice. Each slice's answers are written in one
 * transaction of a few statements before the next slice starts, so a check cut short keeps every slice it finished.
 */

export type IndirectCheck = {checked: number; advisories: number; leftOut: number; outcomes: SourceOutcome[]};

/** When an indirect package was last tried, null when never: as `dependencyLastTried` for direct ones. */
const lastTried = sql`case when ${appIndirectPackages.checkedAt} is null and ${appIndirectPackages.checkError} is null then null else ${appIndirectPackages.updatedAt} end`;

const ADVISORIES_FAILED = 'OSV.dev did not answer';

export async function checkIndirectPackages(db: AppDatabase, workspaceId: string, appId: string, sources: PackageSources, outOfTime?: AbortSignal): Promise<IndirectCheck> {
  const rows = await db
    .select({id: appIndirectPackages.id, name: appIndirectPackages.name, version: appIndirectPackages.version})
    .from(appIndirectPackages)
    .where(and(eq(appIndirectPackages.workspaceId, workspaceId), eq(appIndirectPackages.appId, appId)))
    .orderBy(sql`${lastTried} asc nulls first`, asc(appIndirectPackages.name), asc(appIndirectPackages.id));
  const done: IndirectCheck = {checked: 0, advisories: 0, leftOut: 0, outcomes: []};
  for (let start = 0; start < rows.length; start += INDIRECT_CHECK_SLICE) {
    if (outOfTime?.aborted) {
      done.leftOut += rows.length - start;
      break;
    }
    const slice = rows.slice(start, start + INDIRECT_CHECK_SLICE);
    const exact = slice.filter((row) => isExactVersion(row.version));
    const notExact = slice.filter((row) => !isExactVersion(row.version)).map((row) => row.id);
    const found = await askOsv(exact, sources, outOfTime);
    if (found === null && outOfTime?.aborted) {
      done.leftOut += rows.length - start;
      break;
    }
    done.checked += slice.length;
    if (found === null) {
      // No usable answer: what was found before and when it was found stay, so the reading shows as stale.
      await markUnavailable(db, slice.map((row) => row.id));
      done.outcomes.push({sourceId: MONITORING_SOURCE_ID.osv, error: ADVISORIES_FAILED});
      continue;
    }
    const answers = exact.map((row, index) => ({packageId: row.id, advisories: found[index]}));
    await db.transaction((tx) => storeAnswers(tx, workspaceId, answers, notExact));
    done.advisories += answers.reduce((total, answer) => total + answer.advisories.length, 0);
    if (exact.length) {
      done.outcomes.push({sourceId: MONITORING_SOURCE_ID.osv, error: null});
    }
  }
  return done;
}

/** OSV's advisories for each package, in order, or null when it gave no usable answer (or the time ran out first). */
async function askOsv(rows: {name: string; version: string}[], sources: PackageSources, outOfTime?: AbortSignal): Promise<IndirectAdvisory[][] | null> {
  if (rows.length === 0) {
    return [];
  }
  try {
    outOfTime?.throwIfAborted();
    const found = await sources.advisories(rows.map(({name, version}) => ({name, version})), outOfTime);
    return found.map((advisories) => advisories.map((advisory) => ({...advisory, fixedVersion: advisory.fixedVersion ?? null, highestFixedVersion: advisory.highestFixedVersion ?? null})));
  } catch {
    return null;
  }
}

/** One slice's answers: checked now, with exactly the advisories found; a version that is not exact cannot be matched. */
async function storeAnswers(tx: AppDatabase, workspaceId: string, answers: {packageId: string; advisories: IndirectAdvisory[]}[], notExact: string[]): Promise<void> {
  const now = new Date();
  const still = new Set<string>();
  for (const ids of chunks(answers.map((answer) => answer.packageId))) {
    // The rows a later lockfile removed meanwhile are gone: their answer is dropped.
    const updated = await tx.update(appIndirectPackages).set({checkedAt: now, checkError: null}).where(inArray(appIndirectPackages.id, ids)).returning({id: appIndirectPackages.id});
    updated.forEach((row) => still.add(row.id));
  }
  for (const ids of chunks(notExact)) {
    await tx.update(appIndirectPackages).set({checkedAt: now, checkError: DEPENDENCY_CHECK_ERROR.invalidVersion}).where(inArray(appIndirectPackages.id, ids));
  }
  await replaceIndirectAdvisories(tx, workspaceId, answers.filter((answer) => still.has(answer.packageId)));
}

async function markUnavailable(db: AppDatabase, ids: string[]): Promise<void> {
  for (const part of chunks(ids)) {
    await db.update(appIndirectPackages).set({checkError: DEPENDENCY_CHECK_ERROR.unavailable}).where(inArray(appIndirectPackages.id, part));
  }
}

/** [130] What the score reads of an indirect package. */
export type IndirectFacts = Pick<IndirectPackageRecord, 'name' | 'version' | 'advisories'>;

/**
 * [130] The points an app loses for its indirect packages: each counted advisory (Critical, High, or unrated: unknown is a
 * gap, never a pass) costs what it costs on a direct package (ADVISORY_POINTS); Moderate and Low ones count nowhere, nor
 * does one marked Not affected (AC8). One advisory costs points once per app: not again when a direct package (`direct`)
 * already counts it, and once however many indirect versions it is on. Packages come from `countedIndirectPackages`.
 */
export function indirectDeductions(packages: IndirectFacts[], direct: KnownAdvisories[] = []): Finding[] {
  const counted = directlyCounted(direct);
  return packages.flatMap((row) =>
    row.advisories.filter(isCountedAdvisory).flatMap((advisory) => {
      const ids = [advisory.id, ...advisory.aliases].map((id) => id.toUpperCase());
      if (ids.some((id) => counted.has(id))) {
        return [];
      }
      ids.forEach((id) => counted.add(id));
      return [
        {
          dimension: HEALTH_DIMENSION.dependencies,
          label: `${SEVERITY_WORD[advisory.severity]} advisory in ${row.name} ${row.version} (indirect)`,
          detail: advisory.summary ? `${advisory.id} · ${advisory.summary}` : advisory.id,
          points: ADVISORY_POINTS[advisory.severity],
          confidence: MATCH_CONFIDENCE.high,
          dueOn: null,
        },
      ];
    }),
  );
}

/** Every id (and alias) the app's direct packages already count, upper-cased: what they found and what was recorded by hand. */
function directlyCounted(direct: KnownAdvisories[]): Set<string> {
  return new Set(
    direct.flatMap((dependency) => {
      const found = foundAdvisoryIds(dependency);
      const byHand = dependency.vulnerabilities.filter((id) => !found.has(id.toUpperCase()));
      return [...affectingAdvisories(dependency).flatMap((advisory) => [advisory.id, ...advisory.aliases]), ...byHand].map((id) => id.toUpperCase());
    }),
  );
}

const SEVERITY_WORD: Record<AdvisorySeverity, string> = {
  [ADVISORY_SEVERITY.critical]: 'Critical',
  [ADVISORY_SEVERITY.high]: 'High',
  [ADVISORY_SEVERITY.medium]: 'Medium',
  [ADVISORY_SEVERITY.low]: 'Low',
  [ADVISORY_SEVERITY.unknown]: 'Unrated',
};
