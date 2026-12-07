import {and, desc, eq, inArray, isNull, or, sql} from 'drizzle-orm';
import {
  CHANGE_KIND,
  CHECK_NOTICES,
  CHECK_NOW_DEADLINE_MS,
  CHECK_READ_STATUS,
  DEPLOY_ENVIRONMENT_PRODUCTION,
  INDIRECT_VERSIONS_SEPARATOR,
  OPEN_MATCH_STATUSES,
  PACKAGE_CHANGE_KINDS,
  STORED_VERSIONS_ORIGIN,
  STORED_VERSIONS_ORIGINS,
  SYNC_SOURCE,
  SYNC_SOURCE_OF_PROVIDER,
  type CheckNoticesStatus,
  type CheckReadStatus,
  type ManifestFile,
  type NoticeSeverity,
  type SourceProvider,
  type StoredVersionsOrigin,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {appDependencies, appIndirectPackages, appNoticeMatches, changeLogEntries, deployReports, notices} from '@/lib/db/schema';
import {DeadlinePassedError, sendBefore, timeLeft} from '@/lib/source-read';
import {assertActiveApp} from './app-scope';
import {checkDependenciesNow, type RefreshSummary} from './dependency-health';
import type {PackageChange} from './dependency-import';
import {NotFoundError} from './errors';
import {indirectNotAnsweredSince, indirectSourceHostsOf, indirectVersionsOf, isIndirectMatch} from './indirect-packages';
import {effectiveStatus} from './notice-actions';
import type {ResolvedMatch} from './notices';
import type {Actor} from './actor';
import {getRepository, linkFromCodeLinks, syncRepositoryReporting, type GithubDeployView, type RepositoryView, type SyncReport} from './source-sync';

/**
 * [131] Check now on an application's Dependencies tab: it links the Code link's repository when it can ([143]), and reads the linked repository's package file first (as the
 * repository sync does), then checks the packages against the npm registry and OSV, and answers what came of it: what
 * was read, what this read changed, the notices this check closed and the packages still at risk, and what it could not
 * find out. With no repository, or a read that failed, it checks the versions stored and says where they came from. Safe
 * to repeat: every answer is this request's own, from what its read and its check did. It starts no work after
 * CHECK_NOW_DEADLINE_MS, and says what that left out. [130] Indirect packages count too: one with a notice still open is
 * still open, a notice on one this check closed is resolved, and one OSV has not answered for makes the answer incomplete.
 */

/** What the repository read came to. On a failed read, `file` and `lastGoodReadAt` are those of the last good read. */
export type CheckRead = {
  status: CheckReadStatus;
  provider: SourceProvider | null;
  /** The repository the read found linked (if the read could not start, the one linked when the check began). */
  repository: string | null;
  branch: string | null;
  file: ManifestFile | null;
  /** Why the read failed (the token, the file, the code host not answering in time, the link changing); null when it read a package file. */
  error: string | null;
  lastGoodReadAt: Date | null;
};

/** A notice match this check closed. */
export type ResolvedNotice = {noticeId: string; component: string; title: string; externalId: string | null; severity: NoticeSeverity};

/**
 * A package with notices still open for this app (new or reviewing, or a snooze whose date has come), and those notices.
 * [130] `isIndirect`: an indirect package, brought in by another package; `currentVersion` then lists the versions the
 * notices are on.
 */
export type OpenPackage = {
  name: string;
  currentVersion: string;
  isIndirect: boolean;
  /** [157] The host it was downloaded from when not the npm registry (for an indirect one, that of the notice's own version); null otherwise. */
  sourceHost: string | null;
  notices: {noticeId: string; title: string; externalId: string | null; severity: NoticeSeverity}[];
};

/** Where some of the stored versions came from, how many packages, and the latest of their changes (null: not known). */
export type StoredVersions = {origin: StoredVersionsOrigin; packages: number; at: Date | null};

/** The latest production deploy report, while production deploys say what runs. */
export type ProductionDeploy = {buildId: string; receivedAt: Date};

export type CheckNowResult = {
  refresh: RefreshSummary;
  /**
   * Packages whose current version this check did not answer: it ran out of time before them, or another write moved
   * them on while it asked. They keep what they had and go first next time.
   */
  notChecked: number;
  /** [130] Indirect packages this check did not answer for: never answered, OSV's last try failed, or it ran out of time first. */
  indirectNotKnown: number;
  /** Whether the notices were updated; when not, what is resolved and still open may be out of date. */
  notices: CheckNoticesStatus;
  read: CheckRead;
  /** What this read changed. */
  changes: PackageChange[];
  /** While production deploys say what runs: the versions this read found that differ, left for the next deploy to show. */
  notApplied: PackageChange[];
  /** The latest production deploy report when deploys say what runs (the read then only added packages), else null. */
  productionDeploy: ProductionDeploy | null;
  /** [155] What the read found of GitHub's production deploys; null on Azure DevOps, or with no read or a failed one. */
  githubDeploy: GithubDeployView | null;
  resolved: ResolvedNotice[];
  stillOpen: OpenPackage[];
  /** Where the versions checked that this read did not give came from (all of them with no read or a failed read). */
  storedVersions: StoredVersions[];
};

const NOT_LINKED: CheckRead = {status: CHECK_READ_STATUS.notLinked, provider: null, repository: null, branch: null, file: null, error: null, lastGoodReadAt: null};
const LINK_CHANGED_DURING_CHECK = 'The repository link changed during the check, so nothing it read was written';
const READ_OUT_OF_TIME = 'Check now ran out of time before the repository could be read, so nothing was written';
const NO_CHECK: RefreshSummary = {checked: 0, notFound: 0, unavailable: 0, invalidVersion: 0, advisories: 0};
/** The change log's sources of a repository read's package facts. */
const REPOSITORY_SOURCES = Object.values(SYNC_SOURCE_OF_PROVIDER);

export async function checkNow(db: AppDatabase, workspaceId: string, appId: string, actor: Actor, send: typeof fetch = fetch): Promise<CheckNowResult> {
  const deadline = new Date(Date.now() + CHECK_NOW_DEADLINE_MS);
  await assertActiveApp(db, workspaceId, appId);
  const indirectBefore = await indirectNamesOf(db, workspaceId, appId);
  const {read, sync} = await readRepository(db, workspaceId, appId, actor, sendBefore(deadline, send));
  const checkStartedAt = new Date();
  const check = await checkBefore(db, workspaceId, appId, deadline);
  const packages = await packagesOf(db, workspaceId, appId);
  const answered = new Set(check.answered.map(({name, version}) => packageKey(name, version)));
  const fromRead = new Set((sync?.packages ?? []).map(({name, currentVersion}) => packageKey(name, currentVersion)));
  const current = new Map(packages.map((row) => [row.name.toLowerCase(), packageKey(row.name, row.currentVersion)]));
  const removedByRead = new Set((sync?.changes ?? []).filter((change) => change.kind === CHANGE_KIND.packageRemoved).map((change) => change.name.toLowerCase()));
  // A match this check closed: on a package whose current version it answered, one this read removed, or [130] an
  // indirect package the app had when the check began (this read moved or removed it, or OSV no longer lists it).
  const isThisChecks = ({component}: ResolvedMatch) => {
    const name = component.toLowerCase();
    const key = current.get(name);
    return key === undefined ? removedByRead.has(name) || indirectBefore.has(name) : answered.has(key);
  };
  return {
    refresh: check.summary,
    notChecked: packages.filter((row) => !answered.has(packageKey(row.name, row.currentVersion))).length,
    indirectNotKnown: await indirectNotAnsweredSince(db, workspaceId, appId, checkStartedAt),
    notices: check.notices,
    read,
    changes: byName(sync?.changes ?? []),
    notApplied: byName(sync?.notApplied ?? []),
    productionDeploy: sync?.isDeploysTruth ? await latestProductionDeploy(db, workspaceId, appId) : null,
    githubDeploy: sync?.githubDeploy ?? null,
    resolved: await resolvedNotices(db, workspaceId, check.resolved.filter(isThisChecks)),
    stillOpen: await stillOpen(db, workspaceId, appId, packages),
    storedVersions: await storedVersions(db, workspaceId, appId, packages.filter((row) => !fromRead.has(packageKey(row.name, row.currentVersion)))),
  };
}

const packageKey = (name: string, version: string) => `${name.toLowerCase()}@${version}`;

const byName = (changes: PackageChange[]) => [...changes].sort((a, b) => a.name.localeCompare(b.name));

const repositoryName = (repository: RepositoryView) => [repository.owner, repository.project, repository.name].filter(Boolean).join('/');

/** A read that did not bring a package file, named by the repository it found linked (or the one linked when the check began) and its last good read. */
function failedRead(repository: RepositoryView, error: string | null): CheckRead {
  return {status: CHECK_READ_STATUS.failed, provider: repository.provider, repository: repositoryName(repository), branch: null, file: repository.manifestFile, error, lastGoodReadAt: repository.syncedAt};
}

/** Reads the linked repository now (`send` stops at the deadline); a read that brought no package file counts as failed. */
async function readRepository(db: AppDatabase, workspaceId: string, appId: string, actor: Actor, send: typeof fetch): Promise<{read: CheckRead; sync: SyncReport | null}> {
  // [143] The Code link's repository is linked first when a connected token can read it, so it is read straight away; by who asked.
  await linkFromCodeLinks(db, workspaceId, send, {appIds: [appId]}, actor);
  // Only to know whether one is linked, and to name it if the read cannot start; the read names the row it read.
  const before = await getRepository(db, workspaceId, appId);
  if (!before) {
    return {read: NOT_LINKED, sync: null};
  }
  const readAt = new Date();
  let sync: SyncReport;
  try {
    sync = await syncRepositoryReporting(db, workspaceId, appId, send, readAt);
  } catch (error: unknown) {
    if (error instanceof DeadlinePassedError) {
      return {read: failedRead(before, READ_OUT_OF_TIME), sync: null};
    }
    // Unlinked between the two looks: the read found no link to read.
    if (error instanceof NotFoundError) {
      return {read: failedRead(before, LINK_CHANGED_DURING_CHECK), sync: null};
    }
    throw error;
  }
  if (sync.isLinkChanged) {
    return {read: failedRead(sync.repository, LINK_CHANGED_DURING_CHECK), sync: null};
  }
  if (!sync.isOk || sync.manifestFile === null) {
    return {read: failedRead(sync.repository, sync.error), sync: null};
  }
  const {provider} = sync.repository;
  return {
    read: {status: CHECK_READ_STATUS.read, provider, repository: repositoryName(sync.repository), branch: sync.branch, file: sync.manifestFile, error: null, lastGoodReadAt: readAt},
    sync,
  };
}

type PackageCheck = {summary: RefreshSummary; resolved: ResolvedMatch[]; answered: {name: string; version: string}[]; notices: CheckNoticesStatus};

/** The package check with the time left; none starts once the deadline has passed, so no package and no notice is checked. */
async function checkBefore(db: AppDatabase, workspaceId: string, appId: string, deadline: Date): Promise<PackageCheck> {
  const budgetMs = timeLeft(deadline) ?? 0;
  if (budgetMs === 0) {
    return {summary: NO_CHECK, resolved: [], answered: [], notices: CHECK_NOTICES.notChecked};
  }
  const check = await checkDependenciesNow(db, workspaceId, appId, budgetMs);
  return {...check, resolved: check.resolved ?? [], notices: check.resolved === null ? CHECK_NOTICES.failed : CHECK_NOTICES.updated};
}

type StoredPackage = {name: string; currentVersion: string; sourceHost: string | null};

/** [130] The names of the app's indirect packages, in lower case. */
async function indirectNamesOf(db: AppDatabase, workspaceId: string, appId: string): Promise<Set<string>> {
  const rows = await db
    .selectDistinct({name: appIndirectPackages.name})
    .from(appIndirectPackages)
    .where(and(eq(appIndirectPackages.workspaceId, workspaceId), eq(appIndirectPackages.appId, appId)));
  return new Set(rows.map((row) => row.name.toLowerCase()));
}

function packagesOf(db: AppDatabase, workspaceId: string, appId: string): Promise<StoredPackage[]> {
  return db
    .select({name: appDependencies.name, currentVersion: appDependencies.currentVersion, sourceHost: appDependencies.sourceHost})
    .from(appDependencies)
    .where(and(eq(appDependencies.workspaceId, workspaceId), eq(appDependencies.appId, appId)));
}

async function latestProductionDeploy(db: AppDatabase, workspaceId: string, appId: string): Promise<ProductionDeploy | null> {
  const [row] = await db
    .select({buildId: deployReports.buildId, receivedAt: deployReports.receivedAt})
    .from(deployReports)
    .where(and(eq(deployReports.workspaceId, workspaceId), eq(deployReports.appId, appId), eq(deployReports.environment, DEPLOY_ENVIRONMENT_PRODUCTION)))
    .orderBy(desc(deployReports.receivedAt))
    .limit(1);
  return row ?? null;
}

const noticeColumns = {noticeId: notices.id, title: notices.title, externalId: notices.externalId, severity: notices.severity};

/** The notices of the matches this check closed, by package. */
async function resolvedNotices(db: AppDatabase, workspaceId: string, matches: ResolvedMatch[]): Promise<ResolvedNotice[]> {
  if (matches.length === 0) {
    return [];
  }
  const rows = await db
    .select(noticeColumns)
    .from(notices)
    .where(and(eq(notices.workspaceId, workspaceId), inArray(notices.id, [...new Set(matches.map((match) => match.noticeId))])));
  const byId = new Map(rows.map((row) => [row.noticeId, {...row, severity: row.severity as NoticeSeverity}]));
  return matches
    .flatMap(({noticeId, component}) => {
      const notice = byId.get(noticeId);
      return notice ? [{...notice, component}] : [];
    })
    .sort((a, b) => a.component.localeCompare(b.component) || a.title.localeCompare(b.title));
}

/**
 * Each package with a notice still open for this app, by name: open as the notice inbox reads it (`effectiveStatus`).
 * [130] A notice on an indirect package is listed apart, with the versions it is on: the match's version says which,
 * as a name can be both a direct package and an indirect one at another version (`isIndirectMatch`).
 */
async function stillOpen(db: AppDatabase, workspaceId: string, appId: string, packages: StoredPackage[]): Promise<OpenPackage[]> {
  const rows = await db
    .select({...noticeColumns, component: appNoticeMatches.component, version: appNoticeMatches.version, status: appNoticeMatches.status, snoozedUntil: appNoticeMatches.snoozedUntil})
    .from(appNoticeMatches)
    .innerJoin(notices, and(eq(notices.id, appNoticeMatches.noticeId), eq(notices.workspaceId, appNoticeMatches.workspaceId)))
    .where(and(eq(appNoticeMatches.workspaceId, workspaceId), eq(appNoticeMatches.appId, appId), isNull(appNoticeMatches.resolvedAt)));
  const byName = new Map(packages.map((row) => [row.name, row]));
  const components = rows.map((row) => row.component);
  const [indirect, indirectHosts] = await Promise.all([indirectVersionsOf(db, workspaceId, appId, components), indirectSourceHostsOf(db, workspaceId, appId, components)]);
  const packageOf = (component: string, version: string | null) => {
    const stored = byName.get(component);
    const versions = indirect.get(component.toLowerCase());
    if (versions !== undefined && isIndirectMatch(version, stored?.currentVersion, versions)) {
      // Only a copy at the match's own version: with none, no host is claimed for the name's other copies.
      const host = indirectHosts.get(component.toLowerCase())?.find((each) => version?.split(INDIRECT_VERSIONS_SEPARATOR).includes(each.version))?.host ?? null;
      return {name: component, currentVersion: version ?? versions, isIndirect: true, sourceHost: host};
    }
    return stored ? {name: stored.name, currentVersion: stored.currentVersion, isIndirect: false, sourceHost: stored.sourceHost} : null;
  };
  const open = new Map<string, OpenPackage>();
  for (const {component, version, status, snoozedUntil, ...notice} of rows) {
    const stored = packageOf(component, version);
    if (stored && OPEN_MATCH_STATUSES.includes(effectiveStatus({status, snoozedUntil}))) {
      const key = `${component}:${stored.isIndirect}`;
      const entry = open.get(key) ?? {...stored, notices: []};
      entry.notices.push({...notice, severity: notice.severity as NoticeSeverity});
      open.set(key, entry);
    }
  }
  return [...open.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Where the stored versions came from, by the change log's latest fact for each package that changed what the app has:
 * a production deploy report or a repository read, and when (another environment's report changes nothing, so its facts
 * do not count). A version that no fact gives (entered by hand, from a file sent to the import API, or set before facts
 * were kept) is `unknown`, with no date: the register does not record who set it or when.
 */
async function storedVersions(db: AppDatabase, workspaceId: string, appId: string, packages: StoredPackage[]): Promise<StoredVersions[]> {
  const subject = sql`lower(${changeLogEntries.subject})`;
  const facts = await db
    .selectDistinctOn([subject], {subject: changeLogEntries.subject, source: changeLogEntries.source, toValue: changeLogEntries.toValue, occurredAt: changeLogEntries.occurredAt})
    .from(changeLogEntries)
    .leftJoin(deployReports, and(eq(deployReports.id, changeLogEntries.deployReportId), eq(deployReports.workspaceId, changeLogEntries.workspaceId)))
    .where(
      and(
        eq(changeLogEntries.workspaceId, workspaceId),
        eq(changeLogEntries.appId, appId),
        inArray(changeLogEntries.kind, [...PACKAGE_CHANGE_KINDS]),
        or(inArray(changeLogEntries.source, REPOSITORY_SOURCES), eq(deployReports.environment, DEPLOY_ENVIRONMENT_PRODUCTION)),
      ),
    )
    .orderBy(subject, desc(changeLogEntries.occurredAt), desc(changeLogEntries.createdAt));
  const latest = new Map(facts.map((fact) => [fact.subject.toLowerCase(), fact]));
  const groups = new Map<StoredVersionsOrigin, StoredVersions>();
  for (const {name, currentVersion} of packages) {
    const fact = latest.get(name.toLowerCase());
    const isFact = fact !== undefined && fact.toValue === currentVersion;
    const origin = !isFact ? STORED_VERSIONS_ORIGIN.unknown : fact.source === SYNC_SOURCE.deployReport ? STORED_VERSIONS_ORIGIN.deployReport : STORED_VERSIONS_ORIGIN.repository;
    const group = groups.get(origin) ?? {origin, packages: 0, at: null};
    group.packages += 1;
    if (isFact && (group.at === null || fact.occurredAt > group.at)) {
      group.at = fact.occurredAt;
    }
    groups.set(origin, group);
  }
  return STORED_VERSIONS_ORIGINS.flatMap((origin) => groups.get(origin) ?? []);
}
