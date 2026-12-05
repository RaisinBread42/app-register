import {and, eq, sql} from 'drizzle-orm';
import {
  CHANGE_KIND,
  DEPLOY_FIELD_MAX_LENGTH,
  DEPLOY_REPORT_MAX_PACKAGES,
  PACKAGE_ECOSYSTEMS,
  SCORE_CAUSE,
  SYNC_SOURCE,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {changeLogEntries, deployReports} from '@/lib/db/schema';
import {lockActiveApp} from './app-scope';
import {recordFacts} from './change-log';
import {dependencyName, dependencyVersion} from './dependencies';
import {applyPackages, type ImportedPackage, type PackageChange} from './dependency-import';
import {errorCode, NotFoundError, ValidationError} from './errors';
import {syncAppNotices} from './notices';
import {recordDriftBeforeEdit, recordScoreChangeSafely} from './score-history';
import {isPlainObject} from './validation';

/**
 * [85] Deploy reports: a CI pipeline posts the packages a build deployed (ecosystem, name, version) with its build id,
 * environment and commit. The report is compared with the app's packages, never written over them blindly: what was
 * added, removed or moved to another version is a fact in the change log, the app's packages are brought in line, and a
 * notice that matched a version the build no longer runs closes, with the build as its evidence. One report per app and
 * build: the same build sent again changes nothing and answers with the first report.
 */

export type DeployReportView = {
  id: string;
  appId: string;
  buildId: string;
  environment: string;
  commit: string;
  packageCount: number;
  receivedAt: Date;
  /** What the report changed, counted from its facts. */
  changes: {added: number; removed: number; changed: number; noticesResolved: number};
};

type ValidReport = {buildId: string; environment: string; commit: string; packages: ImportedPackage[]};

/** Printable text of 1 to DEPLOY_FIELD_MAX_LENGTH characters, with no control characters. */
function field(value: unknown, label: string): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text || text.length > DEPLOY_FIELD_MAX_LENGTH || /[\u0000-\u001f\u007f]/.test(text)) {
    throw new ValidationError(`${label}: 1 to ${DEPLOY_FIELD_MAX_LENGTH} characters`);
  }
  return text;
}

/** The report as sent, or a 400 naming what is wrong. An empty list is refused: it would read as every package removed. */
export function validDeployReport(body: unknown): ValidReport {
  if (!isPlainObject(body)) {
    throw new ValidationError('The report must be a JSON object with buildId, environment, commit and packages');
  }
  const {packages} = body;
  if (!Array.isArray(packages) || packages.length === 0) {
    throw new ValidationError('packages: a list of at least one {ecosystem, name, version}; a build with no packages has nothing to report');
  }
  if (packages.length > DEPLOY_REPORT_MAX_PACKAGES) {
    throw new ValidationError(`packages: at most ${DEPLOY_REPORT_MAX_PACKAGES} in one report; nothing was recorded`);
  }
  const byName = new Map<string, ImportedPackage>();
  for (const item of packages) {
    if (!isPlainObject(item) || !(PACKAGE_ECOSYSTEMS as readonly unknown[]).includes(item.ecosystem)) {
      throw new ValidationError(`Each package needs ecosystem (one of: ${PACKAGE_ECOSYSTEMS.join(', ')}), name and version`);
    }
    const name = dependencyName(item.name);
    const currentVersion = dependencyVersion(item.version, `version of ${name}`);
    const known = byName.get(name.toLowerCase());
    if (known && known.currentVersion !== currentVersion) {
      throw new ValidationError(`"${name}" is listed twice with different versions`);
    }
    byName.set(name.toLowerCase(), {name, currentVersion, isDev: false});
  }
  return {buildId: field(body.buildId, 'buildId'), environment: field(body.environment, 'environment'), commit: field(body.commit, 'commit'), packages: [...byName.values()]};
}

/**
 * Receives a deploy report for an active app of the workspace (404 otherwise). `isAddOnly`: an AI agent's report
 * ([59]) removes nothing. Answers the report, and whether this call recorded it or found it already recorded.
 */
export async function receiveDeployReport(
  db: AppDatabase,
  workspaceId: string,
  appId: string,
  body: unknown,
  options: {isAddOnly?: boolean; now?: Date} = {},
): Promise<{report: DeployReportView; isNew: boolean}> {
  const report = validDeployReport(body);
  const now = options.now ?? new Date();
  if (!isUuid(appId)) {
    throw new NotFoundError('App not found');
  }
  await recordDriftBeforeEdit(db, workspaceId, appId);
  const written = await db.transaction(async (tx) => {
    // Reports of one app run one at a time, so the same build sent twice at once is recorded once.
    await lockActiveApp(tx, workspaceId, appId);
    const [existing] = await tx
      .select({id: deployReports.id})
      .from(deployReports)
      .where(and(eq(deployReports.workspaceId, workspaceId), eq(deployReports.appId, appId), eq(deployReports.buildId, report.buildId)));
    if (existing) {
      return {id: existing.id, changes: null};
    }
    const id = newId();
    await tx.insert(deployReports).values({id, workspaceId, appId, buildId: report.buildId, environment: report.environment, commitSha: report.commit, packageCount: report.packages.length, receivedAt: now});
    const {changes} = await applyPackages(tx, workspaceId, appId, report.packages, {
      isAddOnly: options.isAddOnly,
      isRuntimeOnly: true,
      changeSource: {source: SYNC_SOURCE.deployReport, buildId: report.buildId, deployReportId: id, occurredAt: now},
    });
    return {id, changes};
  });
  if (written.changes) {
    await closeNoticesOfOldVersions(db, workspaceId, appId, written.changes, {buildId: report.buildId, deployReportId: written.id, now});
  }
  return {report: await getDeployReport(db, workspaceId, written.id), isNew: written.changes !== null};
}

/**
 * Brings the app's notices in line now that the build no longer runs some versions, and records each match that closed
 * on a package the build removed or changed as a fact naming the build. A failure is logged by name and leaves the
 * report as it is: the next check closes them.
 */
async function closeNoticesOfOldVersions(db: AppDatabase, workspaceId: string, appId: string, changes: PackageChange[], build: {buildId: string; deployReportId: string; now: Date}): Promise<void> {
  const moved = new Map(changes.filter((change) => change.kind !== CHANGE_KIND.packageAdded).map((change) => [change.name.toLowerCase(), change]));
  if (moved.size === 0) {
    return;
  }
  try {
    const resolved = await syncAppNotices(db, workspaceId, appId, build.now);
    await recordFacts(
      db,
      workspaceId,
      resolved.flatMap(({noticeId, component}) => {
        const change = moved.get(component.toLowerCase());
        return change
          ? [{appId, source: SYNC_SOURCE.deployReport, kind: CHANGE_KIND.noticeResolved, subject: change.name, fromValue: change.from, toValue: change.to, buildId: build.buildId, deployReportId: build.deployReportId, noticeId, occurredAt: build.now}]
          : [];
      }),
    );
  } catch (error) {
    console.error('Deploy report notice sync failed', {name: (error as Error | undefined)?.name, code: errorCode(error)});
  }
  await recordScoreChangeSafely(db, workspaceId, appId, SCORE_CAUSE.dependencyEdit, build.now);
}

export async function getDeployReport(db: AppDatabase, workspaceId: string, id: string): Promise<DeployReportView> {
  const [row] = isUuid(id) ? await db.select().from(deployReports).where(and(eq(deployReports.workspaceId, workspaceId), eq(deployReports.id, id))) : [];
  if (!row) {
    throw new NotFoundError('Deploy report not found');
  }
  const counts = await db
    .select({kind: changeLogEntries.kind, n: sql<number>`count(*)::int`})
    .from(changeLogEntries)
    .where(and(eq(changeLogEntries.workspaceId, workspaceId), eq(changeLogEntries.deployReportId, id)))
    .groupBy(changeLogEntries.kind);
  const count = (kind: string) => counts.find((row) => row.kind === kind)?.n ?? 0;
  return {
    id: row.id,
    appId: row.appId,
    buildId: row.buildId,
    environment: row.environment,
    commit: row.commitSha,
    packageCount: row.packageCount,
    receivedAt: row.receivedAt,
    changes: {added: count(CHANGE_KIND.packageAdded), removed: count(CHANGE_KIND.packageRemoved), changed: count(CHANGE_KIND.packageChanged), noticesResolved: count(CHANGE_KIND.noticeResolved)},
  };
}
