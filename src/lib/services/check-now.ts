import {and, eq, inArray, isNotNull, isNull, max} from 'drizzle-orm';
import {
  CHANGE_KIND,
  CHECK_READ_STATUS,
  DEPENDENCY_SOURCE,
  DEPLOY_ENVIRONMENT_PRODUCTION,
  OPEN_MATCH_STATUSES,
  STORED_VERSIONS_ORIGIN,
  STORED_VERSIONS_ORIGINS,
  type CheckReadStatus,
  type ManifestFile,
  type NoticeSeverity,
  type SourceProvider,
  type StoredVersionsOrigin,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {appDependencies, appNoticeMatches, deployReports, notices} from '@/lib/db/schema';
import {assertActiveApp} from './app-scope';
import {refreshDependencyHealth, type RefreshSummary} from './dependency-health';
import type {PackageChange} from './dependency-import';
import {getRepository, syncRepository} from './source-sync';

/**
 * [131] Check now on an application's Dependencies tab: it reads the linked repository's package file first (as the
 * repository sync does), then checks the packages against the npm registry and OSV, and answers what came of it: what
 * was read, what changed, the notices the check closed and the packages still at risk. With no repository, or a read
 * that failed, it checks the versions stored and says where they came from. Safe to repeat: every answer is this
 * request's own, worked out from what it read and what it stored.
 */

/** What the repository read came to. On a failed read, `file` and `lastGoodReadAt` are those of the last good read. */
export type CheckRead = {
  status: CheckReadStatus;
  provider: SourceProvider | null;
  repository: string | null;
  branch: string | null;
  file: ManifestFile | null;
  /** Why the read failed (the token, the file, the code host not answering in time); null when it read a package file. */
  error: string | null;
  lastGoodReadAt: Date | null;
};

/** A notice match this request closed. */
export type ResolvedNotice = {noticeId: string; component: string; title: string; externalId: string | null; severity: NoticeSeverity};

/** A package with notices still open for this app (new or reviewing), and those notices. */
export type OpenPackage = {
  name: string;
  currentVersion: string;
  notices: {noticeId: string; title: string; externalId: string | null; severity: NoticeSeverity}[];
};

/** Where some of the stored versions came from, how many packages, and when (a deploy: the latest production report; else when the newest was added). */
export type StoredVersions = {origin: StoredVersionsOrigin; packages: number; at: Date | null};

export type CheckNowResult = {
  refresh: RefreshSummary;
  read: CheckRead;
  changes: PackageChange[];
  resolved: ResolvedNotice[];
  stillOpen: OpenPackage[];
  /** Filled when no repository read a package file this time, so the versions checked may be out of date. */
  storedVersions: StoredVersions[];
};

const NOT_LINKED: CheckRead = {status: CHECK_READ_STATUS.notLinked, provider: null, repository: null, branch: null, file: null, error: null, lastGoodReadAt: null};

export async function checkNow(db: AppDatabase, workspaceId: string, appId: string, send: typeof fetch = fetch): Promise<CheckNowResult> {
  await assertActiveApp(db, workspaceId, appId);
  const packagesBefore = await packagesOf(db, workspaceId, appId);
  const openBefore = await openMatchIds(db, workspaceId, appId);
  const read = await readRepository(db, workspaceId, appId, send);
  const refresh = await refreshDependencyHealth(db, workspaceId, appId);
  const packagesAfter = await packagesOf(db, workspaceId, appId);
  return {
    refresh,
    read,
    changes: packageChanges(packagesBefore, packagesAfter),
    resolved: await resolvedSince(db, workspaceId, openBefore),
    stillOpen: await stillOpen(db, workspaceId, appId, packagesAfter),
    storedVersions: read.status === CHECK_READ_STATUS.read ? [] : await storedVersions(db, workspaceId, appId),
  };
}

/** Reads the linked repository now; a read that brought no package file counts as failed, and the last good one is named. */
async function readRepository(db: AppDatabase, workspaceId: string, appId: string, send: typeof fetch): Promise<CheckRead> {
  if (!(await getRepository(db, workspaceId, appId))) {
    return NOT_LINKED;
  }
  const sync = await syncRepository(db, workspaceId, appId, send);
  const repository = await getRepository(db, workspaceId, appId);
  const isRead = sync.isOk && sync.manifestFile !== null;
  return {
    status: isRead ? CHECK_READ_STATUS.read : CHECK_READ_STATUS.failed,
    provider: repository?.provider ?? null,
    repository: repository ? [repository.owner, repository.project, repository.name].filter(Boolean).join('/') : null,
    branch: isRead ? (repository?.defaultBranch ?? null) : null,
    file: isRead ? sync.manifestFile : (repository?.manifestFile ?? null),
    error: isRead ? null : sync.error,
    lastGoodReadAt: repository?.syncedAt ?? null,
  };
}

type StoredPackage = {name: string; currentVersion: string};

function packagesOf(db: AppDatabase, workspaceId: string, appId: string): Promise<StoredPackage[]> {
  return db
    .select({name: appDependencies.name, currentVersion: appDependencies.currentVersion})
    .from(appDependencies)
    .where(and(eq(appDependencies.workspaceId, workspaceId), eq(appDependencies.appId, appId)));
}

/** Packages added, removed or moved to another version between two readings, by name (case-insensitive). */
function packageChanges(before: StoredPackage[], after: StoredPackage[]): PackageChange[] {
  const was = new Map(before.map((row) => [row.name.toLowerCase(), row]));
  const now = new Map(after.map((row) => [row.name.toLowerCase(), row]));
  const changes: PackageChange[] = [];
  for (const [key, row] of now) {
    const old = was.get(key);
    if (!old) {
      changes.push({kind: CHANGE_KIND.packageAdded, name: row.name, from: null, to: row.currentVersion});
    } else if (old.currentVersion !== row.currentVersion) {
      changes.push({kind: CHANGE_KIND.packageChanged, name: row.name, from: old.currentVersion, to: row.currentVersion});
    }
  }
  for (const [key, row] of was) {
    if (!now.has(key)) {
      changes.push({kind: CHANGE_KIND.packageRemoved, name: row.name, from: row.currentVersion, to: null});
    }
  }
  return changes.sort((a, b) => a.name.localeCompare(b.name));
}

async function openMatchIds(db: AppDatabase, workspaceId: string, appId: string): Promise<string[]> {
  const rows = await db
    .select({id: appNoticeMatches.id})
    .from(appNoticeMatches)
    .where(and(eq(appNoticeMatches.workspaceId, workspaceId), eq(appNoticeMatches.appId, appId), isNull(appNoticeMatches.resolvedAt)));
  return rows.map((row) => row.id);
}

const noticeColumns = {noticeId: notices.id, title: notices.title, externalId: notices.externalId, severity: notices.severity};

/** The matches that were open before this request and are closed now: what the read and the check resolved. */
async function resolvedSince(db: AppDatabase, workspaceId: string, openBefore: string[]): Promise<ResolvedNotice[]> {
  if (openBefore.length === 0) {
    return [];
  }
  const rows = await db
    .select({...noticeColumns, component: appNoticeMatches.component})
    .from(appNoticeMatches)
    .innerJoin(notices, and(eq(notices.id, appNoticeMatches.noticeId), eq(notices.workspaceId, appNoticeMatches.workspaceId)))
    .where(and(eq(appNoticeMatches.workspaceId, workspaceId), inArray(appNoticeMatches.id, openBefore), isNotNull(appNoticeMatches.resolvedAt)));
  return rows
    .map((row) => ({...row, severity: row.severity as NoticeSeverity}))
    .sort((a, b) => a.component.localeCompare(b.component) || a.title.localeCompare(b.title));
}

/** Each package with a notice still open for this app (new or reviewing, as the notice inbox's Open), by name. */
async function stillOpen(db: AppDatabase, workspaceId: string, appId: string, packages: StoredPackage[]): Promise<OpenPackage[]> {
  const rows = await db
    .select({...noticeColumns, component: appNoticeMatches.component})
    .from(appNoticeMatches)
    .innerJoin(notices, and(eq(notices.id, appNoticeMatches.noticeId), eq(notices.workspaceId, appNoticeMatches.workspaceId)))
    .where(
      and(
        eq(appNoticeMatches.workspaceId, workspaceId),
        eq(appNoticeMatches.appId, appId),
        isNull(appNoticeMatches.resolvedAt),
        inArray(appNoticeMatches.status, [...OPEN_MATCH_STATUSES]),
      ),
    );
  const byName = new Map(packages.map((row) => [row.name, row]));
  const open = new Map<string, OpenPackage>();
  for (const {component, ...notice} of rows) {
    const stored = byName.get(component);
    if (stored) {
      const entry = open.get(component) ?? {name: stored.name, currentVersion: stored.currentVersion, notices: []};
      entry.notices.push({...notice, severity: notice.severity as NoticeSeverity});
      open.set(component, entry);
    }
  }
  return [...open.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Where the stored versions came from: a production deploy report (when the latest arrived), an import from a package
 * file or an earlier repository read, or entered by hand (when the newest of them was added).
 */
async function storedVersions(db: AppDatabase, workspaceId: string, appId: string): Promise<StoredVersions[]> {
  const rows = await db
    .select({source: appDependencies.source, deployComponent: appDependencies.deployComponent, createdAt: appDependencies.createdAt})
    .from(appDependencies)
    .where(and(eq(appDependencies.workspaceId, workspaceId), eq(appDependencies.appId, appId)));
  const originOf = (row: (typeof rows)[number]): StoredVersionsOrigin =>
    row.deployComponent !== null ? STORED_VERSIONS_ORIGIN.deployReport : row.source === DEPENDENCY_SOURCE.import ? STORED_VERSIONS_ORIGIN.import : STORED_VERSIONS_ORIGIN.manual;
  const [deploy] = await db
    .select({at: max(deployReports.receivedAt)})
    .from(deployReports)
    .where(and(eq(deployReports.workspaceId, workspaceId), eq(deployReports.appId, appId), eq(deployReports.environment, DEPLOY_ENVIRONMENT_PRODUCTION)));
  const result: StoredVersions[] = [];
  for (const origin of STORED_VERSIONS_ORIGINS) {
    const own = rows.filter((row) => originOf(row) === origin);
    if (own.length > 0) {
      const newest = own.reduce((latest, row) => (row.createdAt > latest ? row.createdAt : latest), own[0].createdAt);
      result.push({origin, packages: own.length, at: origin === STORED_VERSIONS_ORIGIN.deployReport ? (deploy?.at ?? null) : newest});
    }
  }
  return result;
}
