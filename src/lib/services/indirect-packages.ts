import {and, asc, desc, eq, inArray, isNotNull, isNull, lt, or, sql, type SQL} from 'drizzle-orm';
import {
  ADVISORY_SEVERITIES,
  CHANGE_KIND,
  COUNTED_INDIRECT_SEVERITIES,
  DEPENDENCY_CHECK_ERROR,
  INDIRECT_PACKAGES_SUBJECT,
  INDIRECT_VERSIONS_SEPARATOR,
  INDIRECT_WRITE_CHUNK,
  PACKAGE_ECOSYSTEM,
  type AdvisorySeverity,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {
  appDependencies,
  appIndirectPackages,
  appIndirectPackageVias,
  appIndirectReads,
  apps,
  indirectAdvisoryAliases,
  indirectNotAffected,
  indirectPackageAdvisories,
  type AppIndirectPackageRow,
} from '@/lib/db/schema';
import {advisoryUrl, type Advisory} from './advisories';
import {recordFacts, type ChangeSource} from './change-log';
import {isNotAffected, type FoundAdvisory, type NotAffectedRecord} from './dependency-advisories';
import {NotFoundError} from './errors';
import {packageKey, type IndirectPackage} from './lockfile-tree';

/**
 * [130] An app's indirect runtime packages: what its lockfile installs that is not a direct dependency, one row per
 * name and version, with the direct packages that bring each in and the advisories OSV lists for it. Kept apart from
 * `app_dependencies`, so nothing that reads direct dependencies (Update available, counts, exports, the API's
 * dependency list, deploy removals) ever sees them; only what must count their advisories reads them here.
 * Every read and write is a few statements whatever the number of packages, never one per package.
 */

/**
 * An advisory found on an indirect package, with the first version OSV lists as fixing it there (null: it lists none),
 * and (AC8) the Not affected record that applies to it on that package and version, if any. [150] Its highest fixed
 * version is stored, never read back into the API.
 */
export type IndirectAdvisory = FoundAdvisory & {fixedVersion: string | null; highestFixedVersion?: string | null};

/** An indirect package with the direct packages that bring it in (up to INDIRECT_VIA_MAX of `viaCount`) and its advisories. */
export type IndirectPackageRecord = AppIndirectPackageRow & {via: string[]; advisories: IndirectAdvisory[]};

/** JSON shape of an indirect package in the API. */
export type IndirectPackageView = Pick<AppIndirectPackageRow, 'id' | 'name' | 'version' | 'viaCount' | 'sourceHost' | 'checkedAt' | 'checkError'> & {
  via: string[];
  advisories: IndirectAdvisory[];
  /** True when a counted advisory (Critical, High or unrated, not marked Not affected) makes it count (status, at-risk counts, score, notices). */
  isAtRisk: boolean;
};

/**
 * What the app's Dependencies tab and detail answer show of its indirect packages: when a lockfile last gave them (null:
 * none has, so they are unknown, never "none"), how many, how many are at risk, how many OSV has not answered for yet
 * (`notChecked`) or failed to answer for on its latest attempt (`failed`), and every one with an advisory.
 */
export type IndirectSummary = {readAt: Date | null; count: number; atRisk: number; notChecked: number; failed: number; withAdvisories: IndirectPackageView[]};

/**
 * [130] What the score reads of an app's indirect packages beyond their advisories, as for direct ones: how many there
 * are, how many have a reading (current or stale), how many OSV has not answered for yet, how many it failed to answer
 * for on its latest attempt, and the oldest reading those still show. Unknown is never a pass.
 */
export type IndirectReadings = {count: number; withReading: number; notChecked: number; failed: number; failedSince: Date | null};

/** How a list of indirect packages is applied: as `applyPackages` applies direct ones. */
export type IndirectApplyOptions = {isAddOnly?: boolean; isNewPackagesOnly?: boolean; deployComponent?: string};

type ExistingRow = Pick<AppIndirectPackageRow, 'id' | 'name' | 'version' | 'deployComponent' | 'viaCount' | 'sourceHost'>;

/** What a list would do to the app's indirect packages, by name and version. */
/** A package the app has and the new list still names: its row, and what the list says of it now. */
type KeptPackage = {row: ExistingRow; item: IndirectPackage};

type IndirectPlan = {added: IndirectPackage[]; kept: KeptPackage[]; gone: ExistingRow[]};

const appRows = (workspaceId: string, appId: string) => and(eq(appIndirectPackages.workspaceId, workspaceId), eq(appIndirectPackages.appId, appId));

/** A package that is also one of the app's direct dependencies at the same version counts once: as direct. */
const notAlsoDirect = sql`not exists (select 1 from ${appDependencies} d where d.app_id = ${appIndirectPackages.appId} and lower(d.name) = lower(${appIndirectPackages.name}) and d.current_version = ${appIndirectPackages.version})`;

function planIndirect(existing: ExistingRow[], indirect: IndirectPackage[], options: IndirectApplyOptions): IndirectPlan {
  const byKey = new Map(existing.map((row) => [packageKey(row.name, row.version), row]));
  const names = new Set(existing.map((row) => row.name.toLowerCase()));
  const plan: IndirectPlan = {added: [], kept: [], gone: []};
  for (const item of indirect) {
    const key = packageKey(item.name, item.version);
    const row = byKey.get(key);
    byKey.delete(key);
    if (row) {
      plan.kept.push({row, item});
    } else if (!options.isNewPackagesOnly || !names.has(item.name.toLowerCase())) {
      // While deploys say what runs, a re-read adds only names the app lacks, never another version of one it has.
      plan.added.push(item);
    }
  }
  const isRemoving = !options.isAddOnly && !options.isNewPackagesOnly;
  // A deploy removes what its own pipeline component reported, and [154] the other versions of a package it lists that no
  // deploy reported (a repository read or a package file stored them), as a direct package takes production's version by
  // name. A package it does not list may be another component's, so it stays, as do another component's packages.
  const reportedNames = new Set(indirect.map((item) => item.name.toLowerCase()));
  const isReplaced = (row: ExistingRow) =>
    options.deployComponent === undefined || row.deployComponent === options.deployComponent || (row.deployComponent === null && reportedNames.has(row.name.toLowerCase()));
  plan.gone = isRemoving ? [...byKey.values()].filter(isReplaced) : [];
  return plan;
}

/** How many package names a plan adds, removes or moves to another version: the one number the change log records. */
function changedNames(plan: IndirectPlan): number {
  return new Set([...plan.added.map((item) => item.name.toLowerCase()), ...plan.gone.map((row) => row.name.toLowerCase())]).size;
}

function existingRows(db: AppDatabase, workspaceId: string, appId: string): Promise<ExistingRow[]> {
  return db
    .select({
      id: appIndirectPackages.id,
      name: appIndirectPackages.name,
      version: appIndirectPackages.version,
      deployComponent: appIndirectPackages.deployComponent,
      viaCount: appIndirectPackages.viaCount,
      sourceHost: appIndirectPackages.sourceHost,
    })
    .from(appIndirectPackages)
    .where(appRows(workspaceId, appId));
}

/** How many indirect package names a list would change, without changing anything: another environment's deploy report. */
export async function compareIndirectPackages(db: AppDatabase, workspaceId: string, appId: string, indirect: IndirectPackage[], options: IndirectApplyOptions = {}): Promise<number> {
  return changedNames(planIndirect(await existingRows(db, workspaceId, appId), indirect, options));
}

/**
 * Makes the app's indirect packages match a lockfile's (or a production deploy report's) list, by name and version, and
 * records when they were read. Call it inside the transaction that holds the app's row (`lockActiveApp`). A version
 * change is the old row removed and a new one added, so what OSV found about the old version goes with it; the new
 * one is unchecked until the follow-up check. Answers how many package names changed.
 */
export async function applyIndirectPackages(
  tx: AppDatabase,
  workspaceId: string,
  appId: string,
  indirect: IndirectPackage[],
  options: IndirectApplyOptions = {},
  now = new Date(),
): Promise<number> {
  const plan = planIndirect(await existingRows(tx, workspaceId, appId), indirect, options);
  const component = options.deployComponent === undefined ? {} : {deployComponent: options.deployComponent};
  const carried = options.deployComponent === undefined ? new Map<string, IndirectAdvisory[]>() : await advisoriesByName(tx, plan.gone);
  for (const ids of chunks(plan.gone.map((row) => row.id))) {
    await tx.delete(appIndirectPackages).where(inArray(appIndirectPackages.id, ids));
  }
  const added = plan.added.map((item) => ({row: {id: newId(), workspaceId, appId, name: item.name, version: item.version, viaCount: item.viaCount, sourceHost: item.sourceHost ?? null, ...component}, item}));
  for (const rows of chunks(added.map(({row}) => row))) {
    await tx.insert(appIndirectPackages).values(rows);
  }
  const viaChanged = await keptWithNewVia(tx, plan.kept);
  await updateKept(tx, plan.kept, viaChanged, options.deployComponent);
  await replaceVias(tx, workspaceId, [...added.map(({row, item}) => ({id: row.id, item})), ...plan.kept.filter(({row}) => viaChanged.has(row.id)).map(({row, item}) => ({id: row.id, item}))], viaChanged);
  // A deploy keeps what was found about a package's old version on its new one until the follow-up check answers for it.
  const carriedOver = added.flatMap(({row}) => (carried.has(row.name.toLowerCase()) ? [{packageId: row.id, advisories: carried.get(row.name.toLowerCase())!}] : []));
  await replaceIndirectAdvisories(tx, workspaceId, carriedOver);
  await tx.insert(appIndirectReads).values({workspaceId, appId, readAt: now}).onConflictDoUpdate({target: appIndirectReads.appId, set: {readAt: now}});
  return changedNames(plan);
}

/** The advisories found on rows about to go, by package name: every version's, each advisory once. */
async function advisoriesByName(tx: AppDatabase, rows: ExistingRow[]): Promise<Map<string, IndirectAdvisory[]>> {
  const found = await advisoriesOf(tx, rows.map((row) => row.id));
  const byName = new Map<string, IndirectAdvisory[]>();
  for (const row of rows) {
    const known = byName.get(row.name.toLowerCase()) ?? [];
    const fresh = (found.get(row.id) ?? []).filter((advisory) => !known.some((other) => other.id === advisory.id));
    byName.set(row.name.toLowerCase(), [...known, ...fresh]);
  }
  return byName;
}

/** The kept packages whose "brought in by" list is not the one stored. */
async function keptWithNewVia(tx: AppDatabase, kept: KeptPackage[]): Promise<Set<string>> {
  const stored = await viasOf(tx, kept.map(({row}) => row.id));
  const isSame = (a: string[], b: string[]) => a.length === b.length && a.every((name, index) => name === b[index]);
  return new Set(kept.filter(({row, item}) => row.viaCount !== item.viaCount || !isSame(stored.get(row.id) ?? [], item.via)).map(({row}) => row.id));
}

/** [157] Where a kept package came from: what the list says, else what is known (a source that does not say keeps it). */
const keptSourceHost = ({row, item}: KeptPackage) => (item.sourceHost === undefined ? row.sourceHost : item.sourceHost);

/**
 * Brings the kept rows' via count, source host and pipeline component up to date: one statement per
 * INDIRECT_WRITE_CHUNK rows, each row's own values from a VALUES list, never one statement per package or per distinct count.
 */
async function updateKept(tx: AppDatabase, kept: KeptPackage[], viaChanged: Set<string>, deployComponent: string | undefined): Promise<void> {
  const changed = kept.filter(
    (each) => viaChanged.has(each.row.id) || keptSourceHost(each) !== each.row.sourceHost || (deployComponent !== undefined && each.row.deployComponent !== deployComponent),
  );
  const component = deployComponent === undefined ? sql`` : sql`, deploy_component = ${deployComponent}`;
  for (const part of chunks(changed)) {
    const values = sql.join(
      part.map((each) => sql`(${each.row.id}::uuid, ${each.item.viaCount}::int, ${keptSourceHost(each)}::text)`),
      sql`, `,
    );
    await tx.execute(
      sql`update ${appIndirectPackages} set via_count = v.via_count, source_host = v.source_host, updated_at = now()${component} from (values ${values}) as v(id, via_count, source_host) where ${appIndirectPackages.id} = v.id`,
    );
  }
}

/** Writes the "brought in by" rows of new packages and of kept ones whose list changed. */
async function replaceVias(tx: AppDatabase, workspaceId: string, packages: {id: string; item: IndirectPackage}[], viaChanged: Set<string>): Promise<void> {
  for (const ids of chunks([...viaChanged])) {
    await tx.delete(appIndirectPackageVias).where(inArray(appIndirectPackageVias.packageId, ids));
  }
  const rows = packages.flatMap(({id, item}) => item.via.map((directName, position) => ({workspaceId, packageId: id, directName, position})));
  for (const part of chunks(rows)) {
    await tx.insert(appIndirectPackageVias).values(part);
  }
}

/** [130] The one fact an import, read or deploy records for its indirect packages: how many names it changed. */
export function recordIndirectChange(db: AppDatabase, workspaceId: string, appId: string, changed: number, from: ChangeSource): Promise<void> {
  if (changed === 0) {
    return Promise.resolve();
  }
  return recordFacts(db, workspaceId, [
    {
      appId,
      source: from.source,
      kind: CHANGE_KIND.indirectPackagesChanged,
      subject: INDIRECT_PACKAGES_SUBJECT,
      ecosystem: PACKAGE_ECOSYSTEM.npm,
      fromValue: null,
      toValue: String(changed),
      buildId: from.buildId,
      deployReportId: from.deployReportId,
      occurredAt: from.occurredAt,
    },
  ]);
}

// --- Reading -----------------------------------------------------------------

/** The indirect packages matching `where` (a filter on `app_indirect_packages`), with via and advisories, by name and version. */
export async function loadIndirectPackages(db: AppDatabase, where: SQL | undefined): Promise<IndirectPackageRecord[]> {
  const rows = await db
    .select()
    .from(appIndirectPackages)
    .where(and(where, notAlsoDirect))
    .orderBy(asc(appIndirectPackages.name), asc(appIndirectPackages.version));
  if (rows.length === 0) {
    return [];
  }
  const ids = rows.map((row) => row.id);
  const via = await viasOf(db, ids);
  const advisories = await advisoriesOf(db, ids);
  const marks = await indirectMarks(db, rows[0].workspaceId, [...new Set(rows.map((row) => row.appId))]);
  return rows.map((row) => {
    const onRow = marks.filter(({appId, record}) => appId === row.appId && record.packageName === row.name && record.version === row.version).map(({record}) => record);
    return {...row, via: via.get(row.id) ?? [], advisories: (advisories.get(row.id) ?? []).map((advisory) => ({...advisory, notAffected: markOn(advisory, onRow)}))};
  });
}

type IndirectMark = {appId: string; record: NotAffectedRecord};

/**
 * [130] AC8: the Not affected records in force on the apps' indirect packages, latest first. Each covers one package name
 * and version, so it applies while the app has them installed.
 */
export async function indirectMarks(db: AppDatabase, workspaceId: string, appIds: string[]): Promise<IndirectMark[]> {
  const marks: IndirectMark[] = [];
  for (const part of chunks(appIds)) {
    const rows = await db
      .select()
      .from(indirectNotAffected)
      .where(and(eq(indirectNotAffected.workspaceId, workspaceId), inArray(indirectNotAffected.appId, part), isNull(indirectNotAffected.withdrawnAt)))
      .orderBy(desc(indirectNotAffected.decidedAt), desc(indirectNotAffected.id));
    for (const {id, appId, advisoryId, packageName, version, reason, decidedByName, decidedByUserId, decidedAt} of rows) {
      marks.push({appId, record: {id, advisoryId, packageName, version, reason, decidedBy: decidedByName, decidedByUserId, decidedAt, isApplying: true}});
    }
  }
  return marks;
}

/** The record on one advisory of a package (by its id or an alias, any case), or null. */
function markOn(advisory: Advisory, records: NotAffectedRecord[]): NotAffectedRecord | null {
  const ids = new Set([advisory.id, ...advisory.aliases].map((id) => id.toUpperCase()));
  return records.find((record) => ids.has(record.advisoryId.toUpperCase())) ?? null;
}

/** An advisory that counts on an indirect package: Critical, High or unrated, and not marked Not affected (AC8). */
export function isCountedAdvisory(advisory: IndirectAdvisory): boolean {
  return isCountedSeverity(advisory.severity) && !isNotAffected(advisory);
}

/**
 * [130] The app's indirect packages that a counted advisory (Critical, High or unrated, not marked Not affected) makes
 * count, each with only those advisories: what the score and the notices read. Several apps at once, in a fixed number
 * of statements.
 */
export async function countedIndirectPackages(db: AppDatabase, workspaceId: string, appIds: string[]): Promise<Map<string, IndirectPackageRecord[]>> {
  const byApp = new Map<string, IndirectPackageRecord[]>();
  if (appIds.length === 0) {
    return byApp;
  }
  const atRisk = sql`exists (select 1 from ${indirectPackageAdvisories} a where a.package_id = ${appIndirectPackages.id} and a.severity in (${sql.join(
    COUNTED_INDIRECT_SEVERITIES.map((severity) => sql`${severity}`),
    sql`, `,
  )}))`;
  const rows = await loadIndirectPackages(db, and(eq(appIndirectPackages.workspaceId, workspaceId), inArray(appIndirectPackages.appId, appIds), atRisk));
  for (const row of rows) {
    const counted = {...row, advisories: row.advisories.filter(isCountedAdvisory)};
    if (counted.advisories.length > 0) {
      byApp.set(row.appId, [...(byApp.get(row.appId) ?? []), counted]);
    }
  }
  return byApp;
}

/** [130] Each app's indirect readings (`IndirectReadings`), several apps at once in one statement; an app with none is left out. */
export async function indirectReadingsByApp(db: AppDatabase, workspaceId: string, appIds: string[]): Promise<Map<string, IndirectReadings>> {
  if (appIds.length === 0) {
    return new Map();
  }
  const {checkedAt, checkError} = appIndirectPackages;
  const isFailed = sql`${checkError} = ${DEPENDENCY_CHECK_ERROR.unavailable}`;
  const rows = await db
    .select({
      appId: appIndirectPackages.appId,
      count: sql<number>`count(*)::int`,
      withReading: sql<number>`(count(*) filter (where ${checkedAt} is not null and ${checkError} is distinct from ${DEPENDENCY_CHECK_ERROR.invalidVersion}))::int`,
      notChecked: sql<number>`(count(*) filter (where ${checkedAt} is null and ${checkError} is null))::int`,
      failed: sql<number>`(count(*) filter (where ${isFailed}))::int`,
      failedSince: sql<Date | null>`min(${checkedAt}) filter (where ${isFailed})`.mapWith(checkedAt),
    })
    .from(appIndirectPackages)
    .where(and(eq(appIndirectPackages.workspaceId, workspaceId), inArray(appIndirectPackages.appId, appIds), notAlsoDirect))
    .groupBy(appIndirectPackages.appId);
  return new Map(rows.map(({appId, ...readings}) => [appId, readings]));
}

/**
 * [130] How many of the app's indirect packages a check that began at `since` did not answer: never answered, OSV's last
 * try failed, left out when the time ran out (an older answer, or none), or a version that is not exact, which OSV cannot
 * be asked about. Their advisories are not known now.
 */
export async function indirectNotAnsweredSince(db: AppDatabase, workspaceId: string, appId: string, since: Date): Promise<number> {
  const {checkedAt, checkError} = appIndirectPackages;
  const [row] = await db
    .select({count: sql<number>`count(*)::int`})
    .from(appIndirectPackages)
    .where(and(appRows(workspaceId, appId), notAlsoDirect, or(isNull(checkedAt), lt(checkedAt, since), eq(checkError, DEPENDENCY_CHECK_ERROR.unavailable), eq(checkError, DEPENDENCY_CHECK_ERROR.invalidVersion))));
  return row?.count ?? 0;
}

/**
 * [130] Whether a notice match on a package name is on the app's indirect package of that name rather than its direct
 * one: there is an indirect one (`indirectVersions`, as `indirectVersionsOf` lists them), and either no direct one or the
 * match's version is not the direct one's but is installed as an indirect one (an indirect match lists each version it
 * is on). A version that is neither falls back to the name: direct when there is a direct one.
 */
export function isIndirectMatch(matchVersion: string | null, directVersion: string | undefined, indirectVersions: string | undefined): boolean {
  if (indirectVersions === undefined) {
    return false;
  }
  if (directVersion === undefined) {
    return true;
  }
  const installed = indirectVersions.split(INDIRECT_VERSIONS_SEPARATOR);
  return matchVersion !== null && matchVersion !== directVersion && matchVersion.split(INDIRECT_VERSIONS_SEPARATOR).every((version) => installed.includes(version));
}

export function isCountedSeverity(severity: AdvisorySeverity): boolean {
  return COUNTED_INDIRECT_SEVERITIES.includes(severity);
}

/** What the app detail shows of its indirect packages: the counts, and every one with an advisory, at risk first. */
export async function indirectSummary(db: AppDatabase, workspaceId: string, appId: string): Promise<IndirectSummary> {
  const [read] = await db.select({readAt: appIndirectReads.readAt}).from(appIndirectReads).where(and(eq(appIndirectReads.workspaceId, workspaceId), eq(appIndirectReads.appId, appId)));
  const {count, notChecked, failed} = (await indirectReadingsByApp(db, workspaceId, [appId])).get(appId) ?? {count: 0, notChecked: 0, failed: 0};
  const withAdvisory = sql`exists (select 1 from ${indirectPackageAdvisories} a where a.package_id = ${appIndirectPackages.id})`;
  const packages = (await loadIndirectPackages(db, and(appRows(workspaceId, appId), withAdvisory))).map(toView);
  return {readAt: read?.readAt ?? null, count, atRisk: packages.filter((row) => row.isAtRisk).length, notChecked, failed, withAdvisories: riskiestFirst(packages)};
}

/** [130] The versions of an app's indirect packages now installed under each of `names`, by name (lower case), joined. */
export async function indirectVersionsOf(db: AppDatabase, workspaceId: string, appId: string, names: string[]): Promise<Map<string, string>> {
  const lower = [...new Set(names.map((name) => name.toLowerCase()))];
  const rows = lower.length
    ? await db
        .select({name: appIndirectPackages.name, version: appIndirectPackages.version})
        .from(appIndirectPackages)
        .where(and(appRows(workspaceId, appId), inArray(sql`lower(${appIndirectPackages.name})`, lower)))
        .orderBy(asc(appIndirectPackages.version))
    : [];
  const versions = new Map<string, string[]>();
  rows.forEach((row) => versions.set(row.name.toLowerCase(), [...(versions.get(row.name.toLowerCase()) ?? []), row.version]));
  return new Map([...versions].map(([name, list]) => [name, list.join(INDIRECT_VERSIONS_SEPARATOR)]));
}

/** [157] The asked-for indirect packages downloaded from outside the npm registry: each version's host, by lower-case name. */
export async function indirectSourceHostsOf(db: AppDatabase, workspaceId: string, appId: string, names: string[]): Promise<Map<string, {version: string; host: string}[]>> {
  const lower = [...new Set(names.map((name) => name.toLowerCase()))];
  const rows = lower.length
    ? await db
        .select({name: appIndirectPackages.name, version: appIndirectPackages.version, host: appIndirectPackages.sourceHost})
        .from(appIndirectPackages)
        .where(and(appRows(workspaceId, appId), inArray(sql`lower(${appIndirectPackages.name})`, lower), isNotNull(appIndirectPackages.sourceHost)))
    : [];
  const hosts = new Map<string, {version: string; host: string}[]>();
  rows.forEach((row) => hosts.set(row.name.toLowerCase(), [...(hosts.get(row.name.toLowerCase()) ?? []), {version: row.version, host: row.host!}]));
  return hosts;
}

/** Every indirect package of an app of the workspace (an archived one's too, as history), at risk first; 404 for any other app. */
export async function listIndirectPackages(db: AppDatabase, workspaceId: string, appId: string): Promise<IndirectPackageView[]> {
  const [app] = isUuid(appId) ? await db.select({id: apps.id}).from(apps).where(and(eq(apps.workspaceId, workspaceId), eq(apps.id, appId))) : [];
  if (!app) {
    throw new NotFoundError('App not found');
  }
  return riskiestFirst((await loadIndirectPackages(db, appRows(workspaceId, appId))).map(toView));
}

function toView(row: IndirectPackageRecord): IndirectPackageView {
  return {
    id: row.id,
    name: row.name,
    version: row.version,
    via: row.via,
    viaCount: row.viaCount,
    sourceHost: row.sourceHost,
    advisories: row.advisories,
    checkedAt: row.checkedAt,
    checkError: row.checkError,
    isAtRisk: row.advisories.some(isCountedAdvisory),
  };
}

/** Worst advisory first: ADVISORY_SEVERITIES runs from critical to unknown. */
const worst = (row: IndirectPackageView) => Math.min(ADVISORY_SEVERITIES.length, ...row.advisories.map((advisory) => ADVISORY_SEVERITIES.indexOf(advisory.severity)));

/** At risk first, then by worst advisory, then by name and version (the order they were read in). */
function riskiestFirst(rows: IndirectPackageView[]): IndirectPackageView[] {
  return rows.map((row, index) => ({row, index})).sort((a, b) => worst(a.row) - worst(b.row) || a.index - b.index).map(({row}) => row);
}

/** The "brought in by" names of each package, in order. */
async function viasOf(db: AppDatabase, ids: string[]): Promise<Map<string, string[]>> {
  const byPackage = new Map<string, string[]>();
  for (const part of chunks(ids)) {
    const rows = await db
      .select({packageId: appIndirectPackageVias.packageId, directName: appIndirectPackageVias.directName})
      .from(appIndirectPackageVias)
      .where(inArray(appIndirectPackageVias.packageId, part))
      .orderBy(asc(appIndirectPackageVias.packageId), asc(appIndirectPackageVias.position));
    for (const row of rows) {
      byPackage.set(row.packageId, [...(byPackage.get(row.packageId) ?? []), row.directName]);
    }
  }
  return byPackage;
}

/** Each package's advisories, in the order the check stored them, with their aliases. */
async function advisoriesOf(db: AppDatabase, ids: string[]): Promise<Map<string, IndirectAdvisory[]>> {
  const byPackage = new Map<string, IndirectAdvisory[]>();
  const byRowId = new Map<string, IndirectAdvisory>();
  for (const part of chunks(ids)) {
    const rows = await db
      .select({advisory: indirectPackageAdvisories, alias: indirectAdvisoryAliases.alias})
      .from(indirectPackageAdvisories)
      .leftJoin(indirectAdvisoryAliases, eq(indirectAdvisoryAliases.advisoryRowId, indirectPackageAdvisories.id))
      .where(inArray(indirectPackageAdvisories.packageId, part))
      .orderBy(asc(indirectPackageAdvisories.packageId), asc(indirectPackageAdvisories.position), asc(indirectAdvisoryAliases.position));
    for (const {advisory: row, alias} of rows) {
      let advisory = byRowId.get(row.id);
      if (!advisory) {
        advisory = {id: row.advisoryId, aliases: [], severity: row.severity, summary: row.summary, url: advisoryUrl(row.advisoryId), fixedVersion: row.fixedVersion};
        byRowId.set(row.id, advisory);
        byPackage.set(row.packageId, [...(byPackage.get(row.packageId) ?? []), advisory]);
      }
      if (alias !== null) {
        advisory.aliases.push(alias);
      }
    }
  }
  return byPackage;
}

/**
 * Makes the advisories of each package exactly what the check found. Call it in the transaction that stores the check's
 * answer; `packages` are the rows still there.
 */
export async function replaceIndirectAdvisories(tx: AppDatabase, workspaceId: string, found: {packageId: string; advisories: IndirectAdvisory[]}[]): Promise<void> {
  for (const ids of chunks(found.map((item) => item.packageId))) {
    await tx.delete(indirectPackageAdvisories).where(inArray(indirectPackageAdvisories.packageId, ids));
  }
  const rows = found.flatMap(({packageId, advisories}) =>
    advisories.map((advisory, position) => ({
      row: {id: newId(), workspaceId, packageId, advisoryId: advisory.id, severity: advisory.severity, summary: advisory.summary, fixedVersion: advisory.fixedVersion, highestFixedVersion: advisory.highestFixedVersion ?? null, position},
      aliases: advisory.aliases,
    })),
  );
  for (const part of chunks(rows)) {
    await tx.insert(indirectPackageAdvisories).values(part.map(({row}) => row));
  }
  const aliases = rows.flatMap(({row, aliases: ids}) => ids.map((alias, position) => ({workspaceId, advisoryRowId: row.id, alias, position})));
  for (const part of chunks(aliases)) {
    await tx.insert(indirectAdvisoryAliases).values(part);
  }
}

/** A list cut into INDIRECT_WRITE_CHUNK pieces, so no statement grows past the database's parameter limit. */
export function chunks<T>(items: T[]): T[][] {
  const parts: T[][] = [];
  for (let start = 0; start < items.length; start += INDIRECT_WRITE_CHUNK) {
    parts.push(items.slice(start, start + INDIRECT_WRITE_CHUNK));
  }
  return parts;
}
