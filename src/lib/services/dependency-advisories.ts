import {and, asc, desc, eq, isNull, type SQL} from 'drizzle-orm';
import {ADVISORY_SEVERITY, ADVISORY_SOURCE, type AdvisorySource} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import {appDependencies, dependencyAdvisories, dependencyAdvisoryAliases, dependencyNotAffected, type AppDependencyRow} from '@/lib/db/schema';
import {advisoryUrl, type Advisory} from './advisories';

/**
 * Reads and writes the advisories of dependencies: one row per advisory in
 * `dependency_advisories`, its other ids in `dependency_advisory_aliases`.
 */

/**
 * [129] A person's record that an advisory does not affect one version of the package: why, who (their name as recorded,
 * which personal-data removal replaces) and when. It applies while the package in use is still `packageName` at
 * `version`; after a rename or a version change it has lapsed, and applies again only if that name and version come back.
 */
export type NotAffectedRecord = {
  id: string;
  advisoryId: string;
  packageName: string;
  version: string;
  reason: string;
  decidedBy: string;
  decidedByUserId: string | null;
  decidedAt: Date;
  isApplying: boolean;
};

/**
 * An advisory the OSV check found, with the Not affected record in force on it: the one that applies, else the latest
 * lapsed one. Loaded advisories always carry it (null when there is none); facts built by hand may leave it out.
 */
/** [157] `fixedVersion`: the first version OSV lists as fixing it above the one in use; null when it lists none. */
export type FoundAdvisory = Advisory & {fixedVersion?: string | null; notAffected?: NotAffectedRecord | null};

/** What is known against one dependency: ids recorded by hand, and what the OSV check found. */
export type KnownAdvisories = {vulnerabilities: string[]; advisories: FoundAdvisory[]};

/** A dependency row with its advisories. */
export type DependencyRecord = AppDependencyRow & KnownAdvisories;

type DependencyKey = Pick<AppDependencyRow, 'id' | 'workspaceId'>;
/** [150] With the first version OSV says fixes it, when the check found one. */
type AdvisoryToStore = Pick<Advisory, 'id' | 'aliases' | 'severity' | 'summary'> & {fixedVersion?: string | null; highestFixedVersion?: string | null};

/** The dependencies matching `where` (a filter on `app_dependencies`) with their advisories, by name. */
export async function loadDependencies(db: AppDatabase, where: SQL | undefined): Promise<DependencyRecord[]> {
  const rows = await db.select().from(appDependencies).where(where).orderBy(asc(appDependencies.name));
  if (rows.length === 0) {
    return [];
  }
  const known = await knownAdvisoriesByDependency(db, where);
  const records = await notAffectedByDependency(db, where);
  return rows.map((row) => {
    const {vulnerabilities, advisories} = known.get(row.id) ?? {vulnerabilities: [], advisories: []};
    const onRow = records.get(row.id) ?? [];
    return {...row, vulnerabilities, advisories: advisories.map((advisory) => ({...advisory, notAffected: recordOn(advisory, onRow, row)}))};
  });
}

/** [129] Whether a person's Not affected record in force stops this advisory counting. */
export function isNotAffected(advisory: FoundAdvisory): boolean {
  return advisory.notAffected?.isApplying === true;
}

/** [129] The found advisories that count: every one no Not affected record applies to. Status, score and notices read only these. */
export function affectingAdvisories(dependency: KnownAdvisories): FoundAdvisory[] {
  return dependency.advisories.filter((advisory) => !isNotAffected(advisory));
}

/** Every id the OSV check found for a dependency, its own and its aliases, upper-cased, counted or not: an id recorded by hand among them is the same advisory. */
export function foundAdvisoryIds(dependency: KnownAdvisories): Set<string> {
  return new Set(dependency.advisories.flatMap((advisory) => [advisory.id, ...advisory.aliases]).map((id) => id.toUpperCase()));
}

/** The found advisory a person means by `id` (its own id or one of its aliases, any case), or undefined. */
export function findAdvisory(dependency: KnownAdvisories, id: string): FoundAdvisory | undefined {
  const wanted = id.toUpperCase();
  return dependency.advisories.find((advisory) => [advisory.id, ...advisory.aliases].some((known) => known.toUpperCase() === wanted));
}

type StoredRecord = Omit<NotAffectedRecord, 'isApplying'>;
type StoredAdvisories = {vulnerabilities: string[]; advisories: FoundAdvisory[]};

/** [129] The record on one advisory: the one for the package and version in use, else the latest lapsed one; null when there is none. */
function recordOn(advisory: Advisory, records: StoredRecord[], inUse: Pick<AppDependencyRow, 'name' | 'currentVersion'>): NotAffectedRecord | null {
  const ids = new Set([advisory.id, ...advisory.aliases].map((id) => id.toUpperCase()));
  const onAdvisory = records.filter((record) => ids.has(record.advisoryId.toUpperCase()));
  const applies = (record: StoredRecord) => record.packageName === inUse.name && record.version === inUse.currentVersion;
  const record = onAdvisory.find(applies) ?? onAdvisory[0];
  return record ? {...record, isApplying: applies(record)} : null;
}

/** [129] The Not affected records not withdrawn on the dependencies matching `where`, by dependency id, latest first. */
async function notAffectedByDependency(db: AppDatabase, where: SQL | undefined): Promise<Map<string, StoredRecord[]>> {
  const rows = await db
    .select({record: dependencyNotAffected})
    .from(dependencyNotAffected)
    .innerJoin(appDependencies, eq(appDependencies.id, dependencyNotAffected.dependencyId))
    .where(and(where, isNull(dependencyNotAffected.withdrawnAt)))
    .orderBy(desc(dependencyNotAffected.decidedAt), desc(dependencyNotAffected.id));
  const byDependency = new Map<string, StoredRecord[]>();
  for (const {record} of rows) {
    const {id, advisoryId, packageName, version, reason, decidedByName, decidedByUserId, decidedAt} = record;
    const stored = {id, advisoryId, packageName, version, reason, decidedBy: decidedByName, decidedByUserId, decidedAt};
    byDependency.set(record.dependencyId, [...(byDependency.get(record.dependencyId) ?? []), stored]);
  }
  return byDependency;
}

/** Advisories of the dependencies matching `where`, by dependency id, each list in the order it was stored. */
async function knownAdvisoriesByDependency(db: AppDatabase, where: SQL | undefined): Promise<Map<string, StoredAdvisories>> {
  const rows = await db
    .select({advisory: dependencyAdvisories, alias: dependencyAdvisoryAliases.alias})
    .from(dependencyAdvisories)
    .innerJoin(appDependencies, eq(appDependencies.id, dependencyAdvisories.dependencyId))
    .leftJoin(dependencyAdvisoryAliases, eq(dependencyAdvisoryAliases.advisoryRowId, dependencyAdvisories.id))
    .where(where)
    .orderBy(asc(dependencyAdvisories.position), asc(dependencyAdvisoryAliases.position));

  const byDependency = new Map<string, StoredAdvisories>();
  const byRowId = new Map<string, FoundAdvisory>();
  for (const {advisory: row, alias} of rows) {
    const known = byDependency.get(row.dependencyId) ?? {vulnerabilities: [], advisories: []};
    byDependency.set(row.dependencyId, known);
    if (row.source === ADVISORY_SOURCE.manual) {
      known.vulnerabilities.push(row.advisoryId);
      continue;
    }
    let advisory = byRowId.get(row.id);
    if (!advisory) {
      advisory = {id: row.advisoryId, aliases: [], severity: row.severity, summary: row.summary, url: advisoryUrl(row.advisoryId), fixedVersion: row.fixedVersion};
      byRowId.set(row.id, advisory);
      known.advisories.push(advisory);
    }
    if (alias !== null) {
      advisory.aliases.push(alias);
    }
  }
  return byDependency;
}

/**
 * Makes the advisories one source recorded for a dependency exactly `advisories`.
 * Call it inside the transaction that changes the dependency.
 */
export async function replaceAdvisories(
  tx: AppDatabase,
  dependency: DependencyKey,
  source: AdvisorySource,
  advisories: AdvisoryToStore[],
): Promise<void> {
  const {id: dependencyId, workspaceId} = dependency;
  await tx
    .delete(dependencyAdvisories)
    .where(and(eq(dependencyAdvisories.dependencyId, dependencyId), eq(dependencyAdvisories.source, source)));
  if (advisories.length === 0) {
    return;
  }
  const rows = advisories.map((advisory, position) => ({
    id: newId(),
    workspaceId,
    dependencyId,
    advisoryId: advisory.id,
    source,
    severity: advisory.severity,
    summary: advisory.summary,
    fixedVersion: advisory.fixedVersion ?? null,
    highestFixedVersion: advisory.highestFixedVersion ?? null,
    position,
  }));
  await tx.insert(dependencyAdvisories).values(rows);
  const aliases = advisories.flatMap((advisory, index) =>
    advisory.aliases.map((alias, position) => ({workspaceId, advisoryRowId: rows[index].id, alias, position})),
  );
  if (aliases.length > 0) {
    await tx.insert(dependencyAdvisoryAliases).values(aliases);
  }
}

/** Records the advisory ids a person typed in, replacing the ones recorded before. */
export function replaceManualAdvisories(tx: AppDatabase, dependency: DependencyKey, ids: string[]): Promise<void> {
  const advisories = ids.map((id) => ({id, aliases: [], severity: ADVISORY_SEVERITY.unknown, summary: ''}));
  return replaceAdvisories(tx, dependency, ADVISORY_SOURCE.manual, advisories);
}

/** Forgets what the OSV check found: it was about another name or version. */
export function clearFoundAdvisories(tx: AppDatabase, dependency: DependencyKey): Promise<void> {
  return replaceAdvisories(tx, dependency, ADVISORY_SOURCE.osv, []);
}
