import {and, desc, eq, inArray, isNull, sql} from 'drizzle-orm';
import {
  CHECK_NOW_DEADLINE_MS,
  CHECK_READ_STATUS,
  DEPLOY_ENVIRONMENT_PRODUCTION,
  OPEN_MATCH_STATUSES,
  PACKAGE_CHANGE_KINDS,
  STORED_VERSIONS_ORIGIN,
  STORED_VERSIONS_ORIGINS,
  SYNC_SOURCE,
  type CheckReadStatus,
  type ManifestFile,
  type NoticeSeverity,
  type SourceProvider,
  type StoredVersionsOrigin,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {appDependencies, appNoticeMatches, changeLogEntries, deployReports, notices} from '@/lib/db/schema';
import {DeadlinePassedError, sendBefore, timeLeft} from '@/lib/source-read';
import {assertActiveApp} from './app-scope';
import {checkDependenciesNow, type RefreshSummary} from './dependency-health';
import type {PackageChange} from './dependency-import';
import {NotFoundError} from './errors';
import {effectiveStatus} from './notice-actions';
import type {ResolvedMatch} from './notices';
import {getRepository, syncRepositoryReporting, type RepositoryView, type SyncReport} from './source-sync';

/**
 * [131] Check now on an application's Dependencies tab: it reads the linked repository's package file first (as the
 * repository sync does), then checks the packages against the npm registry and OSV, and answers what came of it: what
 * was read, what this read changed, the notices this check closed and the packages still at risk, and what it could not
 * find out. With no repository, or a read that failed, it checks the versions stored and says where they came from. Safe
 * to repeat: every answer is this request's own, from what its read and its check did. It starts no work after
 * CHECK_NOW_DEADLINE_MS, and says what that left out.
 */

/** What the repository read came to. On a failed read, `file` and `lastGoodReadAt` are those of the last good read. */
export type CheckRead = {
  status: CheckReadStatus;
  provider: SourceProvider | null;
  /** The repository linked when the check began. */
  repository: string | null;
  branch: string | null;
  file: ManifestFile | null;
  /** Why the read failed (the token, the file, the code host not answering in time, the link changing); null when it read a package file. */
  error: string | null;
  lastGoodReadAt: Date | null;
};

/** A notice match this check closed. */
export type ResolvedNotice = {noticeId: string; component: string; title: string; externalId: string | null; severity: NoticeSeverity};

/** A package with notices still open for this app (new or reviewing, or a snooze whose date has come), and those notices. */
export type OpenPackage = {
  name: string;
  currentVersion: string;
  notices: {noticeId: string; title: string; externalId: string | null; severity: NoticeSeverity}[];
};

/** Where some of the stored versions came from, how many packages, and the latest of their changes (null: not known). */
export type StoredVersions = {origin: StoredVersionsOrigin; packages: number; at: Date | null};

/** The latest production deploy report, while production deploys say what runs. */
export type ProductionDeploy = {buildId: string; receivedAt: Date};

export type CheckNowResult = {
  refresh: RefreshSummary;
  /** Packages not checked: Check now ran out of time before them. They keep what they had and go first next time. */
  notChecked: number;
  /** False when the notices could not be updated: what was resolved and what is still open may then be out of date. */
  isNoticesUpdated: boolean;
  read: CheckRead;
  /** What this read changed. */
  changes: PackageChange[];
  /** While production deploys say what runs: the versions this read found that differ, left for the next deploy to show. */
  notApplied: PackageChange[];
  /** The latest production deploy report when deploys say what runs (the read then only added packages), else null. */
  productionDeploy: ProductionDeploy | null;
  resolved: ResolvedNotice[];
  stillOpen: OpenPackage[];
  /** Filled when the versions checked are not this read's (no read, a failed read, or deploys say what runs). */
  storedVersions: StoredVersions[];
};

const NOT_LINKED: CheckRead = {status: CHECK_READ_STATUS.notLinked, provider: null, repository: null, branch: null, file: null, error: null, lastGoodReadAt: null};
const LINK_CHANGED_DURING_CHECK = 'The repository link changed during the check, so nothing it read was written';
const READ_OUT_OF_TIME = 'Check now ran out of time before the repository could be read, so nothing was written';
const NO_CHECK: RefreshSummary = {checked: 0, notFound: 0, unavailable: 0, advisories: 0};

export async function checkNow(db: AppDatabase, workspaceId: string, appId: string, send: typeof fetch = fetch): Promise<CheckNowResult> {
  const deadline = new Date(Date.now() + CHECK_NOW_DEADLINE_MS);
  await assertActiveApp(db, workspaceId, appId);
  const {read, sync} = await readRepository(db, workspaceId, appId, sendBefore(deadline, send));
  const check = await checkBefore(db, workspaceId, appId, deadline);
  const packages = await packagesOf(db, workspaceId, appId);
  const isDeploysTruth = sync?.isDeploysTruth ?? false;
  return {
    refresh: check.summary,
    notChecked: check.leftOut,
    isNoticesUpdated: check.resolved !== null,
    read,
    changes: byName(sync?.changes ?? []),
    notApplied: byName(sync?.notApplied ?? []),
    productionDeploy: isDeploysTruth ? await latestProductionDeploy(db, workspaceId, appId) : null,
    resolved: await resolvedNotices(db, workspaceId, check.resolved ?? []),
    stillOpen: await stillOpen(db, workspaceId, appId, packages),
    storedVersions: read.status === CHECK_READ_STATUS.read && !isDeploysTruth ? [] : await storedVersions(db, workspaceId, appId, packages),
  };
}

const byName = (changes: PackageChange[]) => [...changes].sort((a, b) => a.name.localeCompare(b.name));

const repositoryName = (repository: RepositoryView) => [repository.owner, repository.project, repository.name].filter(Boolean).join('/');

/** A read that did not bring a package file, named by the repository linked when the check began and its last good read. */
function failedRead(before: RepositoryView, error: string | null): CheckRead {
  return {status: CHECK_READ_STATUS.failed, provider: before.provider, repository: repositoryName(before), branch: null, file: before.manifestFile, error, lastGoodReadAt: before.syncedAt};
}

/** Reads the linked repository now (`send` stops at the deadline); a read that brought no package file counts as failed. */
async function readRepository(db: AppDatabase, workspaceId: string, appId: string, send: typeof fetch): Promise<{read: CheckRead; sync: SyncReport | null}> {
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
    return {read: failedRead(before, LINK_CHANGED_DURING_CHECK), sync: null};
  }
  if (!sync.isOk || sync.manifestFile === null) {
    return {read: failedRead(before, sync.error), sync: null};
  }
  return {
    read: {status: CHECK_READ_STATUS.read, provider: before.provider, repository: repositoryName(before), branch: sync.branch, file: sync.manifestFile, error: null, lastGoodReadAt: readAt},
    sync,
  };
}

/** The package check with the time left; none starts once the deadline has passed, and every package then counts as not checked. */
async function checkBefore(db: AppDatabase, workspaceId: string, appId: string, deadline: Date): Promise<{summary: RefreshSummary; resolved: ResolvedMatch[] | null; leftOut: number}> {
  const budgetMs = timeLeft(deadline) ?? 0;
  if (budgetMs === 0) {
    return {summary: NO_CHECK, resolved: null, leftOut: (await packagesOf(db, workspaceId, appId)).length};
  }
  return checkDependenciesNow(db, workspaceId, appId, budgetMs);
}

type StoredPackage = {name: string; currentVersion: string};

function packagesOf(db: AppDatabase, workspaceId: string, appId: string): Promise<StoredPackage[]> {
  return db
    .select({name: appDependencies.name, currentVersion: appDependencies.currentVersion})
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

/** Each package with a notice still open for this app, by name: open as the notice inbox reads it (`effectiveStatus`). */
async function stillOpen(db: AppDatabase, workspaceId: string, appId: string, packages: StoredPackage[]): Promise<OpenPackage[]> {
  const rows = await db
    .select({...noticeColumns, component: appNoticeMatches.component, status: appNoticeMatches.status, snoozedUntil: appNoticeMatches.snoozedUntil})
    .from(appNoticeMatches)
    .innerJoin(notices, and(eq(notices.id, appNoticeMatches.noticeId), eq(notices.workspaceId, appNoticeMatches.workspaceId)))
    .where(and(eq(appNoticeMatches.workspaceId, workspaceId), eq(appNoticeMatches.appId, appId), isNull(appNoticeMatches.resolvedAt)));
  const byName = new Map(packages.map((row) => [row.name, row]));
  const open = new Map<string, OpenPackage>();
  for (const {component, status, snoozedUntil, ...notice} of rows) {
    const stored = byName.get(component);
    if (stored && OPEN_MATCH_STATUSES.includes(effectiveStatus({status, snoozedUntil}))) {
      const entry = open.get(component) ?? {name: stored.name, currentVersion: stored.currentVersion, notices: []};
      entry.notices.push({...notice, severity: notice.severity as NoticeSeverity});
      open.set(component, entry);
    }
  }
  return [...open.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Where the stored versions came from, by the change log's latest fact for each package: a production deploy report or
 * a repository read, and when. A version that no fact gives (entered by hand, from a file sent to the import API, or set
 * before facts were kept) is `unknown`, with no date: the register does not record who set it or when.
 */
async function storedVersions(db: AppDatabase, workspaceId: string, appId: string, packages: StoredPackage[]): Promise<StoredVersions[]> {
  const subject = sql`lower(${changeLogEntries.subject})`;
  const facts = await db
    .selectDistinctOn([subject], {subject: changeLogEntries.subject, source: changeLogEntries.source, toValue: changeLogEntries.toValue, occurredAt: changeLogEntries.occurredAt})
    .from(changeLogEntries)
    .where(and(eq(changeLogEntries.workspaceId, workspaceId), eq(changeLogEntries.appId, appId), inArray(changeLogEntries.kind, [...PACKAGE_CHANGE_KINDS])))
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
