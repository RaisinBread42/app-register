import {and, eq, gte, inArray, sql} from 'drizzle-orm';
import {
  CHANGE_KIND,
  DEPLOY_COMPONENT_DEFAULT,
  DEPLOY_ENVIRONMENT_PRODUCTION,
  DEPLOY_FIELD_MAX_LENGTH,
  DEPLOY_REPORT_MAX_PACKAGES,
  DEPLOYS_ARE_TRUTH_DAYS,
  MS_PER_DAY,
  PACKAGE_ECOSYSTEMS,
  SYNC_SOURCE,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {changeLogEntries, deployReports} from '@/lib/db/schema';
import type {RecordChange} from './agent-connections';
import {lockActiveApp} from './app-scope';
import {recordFacts, recordPackageFacts} from './change-log';
import {dependencyName, dependencyVersion} from './dependencies';
import {checkAfterDeploy} from './dependency-health';
import {applyPackages, comparePackages, type ImportedPackage} from './dependency-import';
import {NotFoundError, ValidationError} from './errors';
import {isNpmPackageName} from './package-sources';
import {recordDriftBeforeEdit} from './score-history';
import {isPlainObject} from './validation';

/**
 * [85] Deploy reports: a CI pipeline posts the packages a build deployed (ecosystem, name, version) with its build id,
 * environment, pipeline component and commit. The report is compared with the app's packages, never written over them
 * blindly: what was added, removed or moved to another version is a fact in the change log.
 * - Only a production report (one that names no environment is one) brings the app's packages in line; a report for
 *   another environment is kept and its differences recorded as facts, but changes nothing.
 * - A report removes only packages its own pipeline component reported before.
 * - A deploy never closes a notice by itself: the follow-up check (`checkDeployedVersions`) asks the sources about the
 *   deployed versions, and only a match it closes on a package the build changed or removed is recorded as resolved
 *   by the build.
 * One report per app, build and environment: the same one sent again changes nothing and answers with the first.
 */

export type DeployReportView = {
  id: string;
  appId: string;
  buildId: string;
  environment: string;
  component: string;
  commit: string;
  packageCount: number;
  receivedAt: Date;
  /** What the report changed, counted from its facts. */
  changes: {added: number; removed: number; changed: number; noticesResolved: number};
};

type ValidReport = {buildId: string; environment: string; component: string; commit: string; packages: ImportedPackage[]};

/** Line breaks, tabs and other control characters (C0, DEL and C1). */
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
/** Any whitespace or control character: a version has none. */
const WHITESPACE_OR_CONTROL = /[\s\u0000-\u001f\u007f-\u009f]/;

/** Printable text of 1 to DEPLOY_FIELD_MAX_LENGTH characters, with no control characters; `fallback` when left out. */
function field(value: unknown, label: string, fallback?: string): string {
  if (value === undefined && fallback !== undefined) {
    return fallback;
  }
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text || text.length > DEPLOY_FIELD_MAX_LENGTH || CONTROL.test(text)) {
    throw new ValidationError(`${label}: 1 to ${DEPLOY_FIELD_MAX_LENGTH} characters, with no line breaks or control characters`);
  }
  return text;
}

/** One listed package, held to npm's naming rule and to a version with no whitespace or control characters. */
function reportedPackage(item: unknown): ImportedPackage {
  if (!isPlainObject(item) || !(PACKAGE_ECOSYSTEMS as readonly unknown[]).includes(item.ecosystem)) {
    throw new ValidationError(`Each package needs ecosystem (one of: ${PACKAGE_ECOSYSTEMS.join(', ')}), name and version`);
  }
  const name = dependencyName(item.name);
  if (name !== item.name || !isNpmPackageName(name)) {
    throw new ValidationError('Each package name must follow npm\'s naming rule, such as left-pad or @scope/name');
  }
  const currentVersion = dependencyVersion(item.version, `version of ${name}`);
  if (currentVersion !== item.version || WHITESPACE_OR_CONTROL.test(currentVersion)) {
    throw new ValidationError(`version of ${name}: no spaces, line breaks or control characters`);
  }
  return {name, currentVersion, isDev: false};
}

/** The report as sent, or a 400 naming what is wrong. An empty list is refused: it would read as every package removed. */
export function validDeployReport(body: unknown): ValidReport {
  if (!isPlainObject(body)) {
    throw new ValidationError('The report must be a JSON object with buildId, commit and packages');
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
    const reported = reportedPackage(item);
    const known = byName.get(reported.name.toLowerCase());
    if (known && known.currentVersion !== reported.currentVersion) {
      throw new ValidationError(`"${reported.name}" is listed twice with different versions`);
    }
    byName.set(reported.name.toLowerCase(), reported);
  }
  return {
    buildId: field(body.buildId, 'buildId'),
    environment: field(body.environment, 'environment', DEPLOY_ENVIRONMENT_PRODUCTION),
    component: field(body.component, 'component', DEPLOY_COMPONENT_DEFAULT),
    commit: field(body.commit, 'commit'),
    packages: [...byName.values()],
  };
}

/**
 * Receives a deploy report for an active app of the workspace (404 otherwise). `isAddOnly`: an AI agent's report
 * ([59]) removes nothing. `recordChange` is called in the transaction that records a new report, never for one already
 * recorded. Answers the report, and whether this call recorded it or found it already recorded.
 */
export async function receiveDeployReport(
  db: AppDatabase,
  workspaceId: string,
  appId: string,
  body: unknown,
  options: {isAddOnly?: boolean; now?: Date; recordChange?: RecordChange} = {},
): Promise<{report: DeployReportView; isNew: boolean}> {
  const report = validDeployReport(body);
  const now = options.now ?? new Date();
  if (!isUuid(appId)) {
    throw new NotFoundError('App not found');
  }
  const isProduction = report.environment === DEPLOY_ENVIRONMENT_PRODUCTION;
  if (isProduction) {
    await recordDriftBeforeEdit(db, workspaceId, appId);
  }
  const written = await db.transaction(async (tx) => {
    // Reports of one app run one at a time, so the same report sent twice at once is recorded once.
    await lockActiveApp(tx, workspaceId, appId);
    const [existing] = await tx
      .select({id: deployReports.id})
      .from(deployReports)
      .where(and(eq(deployReports.workspaceId, workspaceId), eq(deployReports.appId, appId), eq(deployReports.buildId, report.buildId), eq(deployReports.environment, report.environment)));
    if (existing) {
      return {id: existing.id, isNew: false};
    }
    const id = newId();
    await tx.insert(deployReports).values({id, workspaceId, appId, buildId: report.buildId, environment: report.environment, component: report.component, commitSha: report.commit, packageCount: report.packages.length, receivedAt: now});
    const deploy = {isAddOnly: options.isAddOnly, deployComponent: report.component};
    const changeSource = {source: SYNC_SOURCE.deployReport, buildId: report.buildId, deployReportId: id, occurredAt: now};
    if (isProduction) {
      await applyPackages(tx, workspaceId, appId, report.packages, {...deploy, changeSource});
    } else {
      // Another environment: what it runs differently from production is recorded, and nothing changes.
      await recordPackageFacts(tx, workspaceId, appId, await comparePackages(tx, workspaceId, appId, report.packages, deploy), changeSource);
    }
    await options.recordChange?.(tx);
    return {id, isNew: true};
  });
  return {report: await getDeployReport(db, workspaceId, written.id), isNew: written.isNew};
}

/**
 * The check after a new production report: asks the sources about the app's versions, and records each notice match it
 * closed on a package the build changed or removed as resolved by that build. A match still open (the new version is
 * still affected, or the check ran out of time) records nothing. Another environment's report checks nothing.
 */
export async function checkDeployedVersions(db: AppDatabase, workspaceId: string, deployReportId: string): Promise<void> {
  const report = await getDeployReport(db, workspaceId, deployReportId);
  if (report.environment !== DEPLOY_ENVIRONMENT_PRODUCTION) {
    return;
  }
  const resolved = await checkAfterDeploy(db, workspaceId, report.appId);
  const moved = await db
    .select()
    .from(changeLogEntries)
    .where(and(eq(changeLogEntries.workspaceId, workspaceId), eq(changeLogEntries.deployReportId, deployReportId), inArray(changeLogEntries.kind, [CHANGE_KIND.packageChanged, CHANGE_KIND.packageRemoved])));
  const byName = new Map(moved.map((fact) => [fact.subject.toLowerCase(), fact]));
  await recordFacts(
    db,
    workspaceId,
    resolved.flatMap(({noticeId, component}) => {
      const fact = byName.get(component.toLowerCase());
      return fact
        ? [{appId: report.appId, source: SYNC_SOURCE.deployReport, kind: CHANGE_KIND.noticeResolved, subject: fact.subject, fromValue: fact.fromValue, toValue: fact.toValue, buildId: report.buildId, deployReportId, noticeId, occurredAt: new Date()}]
        : [];
    }),
  );
}

/** True when a production deploy reported on the app in the last DEPLOYS_ARE_TRUTH_DAYS days: deploys then say what runs. */
export async function hasRecentProductionDeploy(db: AppDatabase, workspaceId: string, appId: string, now: Date): Promise<boolean> {
  const [row] = await db
    .select({id: deployReports.id})
    .from(deployReports)
    .where(
      and(
        eq(deployReports.workspaceId, workspaceId),
        eq(deployReports.appId, appId),
        eq(deployReports.environment, DEPLOY_ENVIRONMENT_PRODUCTION),
        gte(deployReports.receivedAt, new Date(now.getTime() - DEPLOYS_ARE_TRUTH_DAYS * MS_PER_DAY)),
      ),
    )
    .limit(1);
  return row !== undefined;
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
    component: row.component,
    commit: row.commitSha,
    packageCount: row.packageCount,
    receivedAt: row.receivedAt,
    changes: {added: count(CHANGE_KIND.packageAdded), removed: count(CHANGE_KIND.packageRemoved), changed: count(CHANGE_KIND.packageChanged), noticesResolved: count(CHANGE_KIND.noticeResolved)},
  };
}
