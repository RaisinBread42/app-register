import {and, eq, gte, inArray, isNull, sql} from 'drizzle-orm';
import {
  BRANCH_NAME_PATTERN,
  CHANGE_KIND,
  COUNTED_INDIRECT_SEVERITIES,
  INDIRECT_VIA_MAX,
  NOTICE_SOURCE,
  type ChangeKind,
  DEPLOY_COMPONENT_DEFAULT,
  DEPLOY_ENVIRONMENT_PRODUCTION,
  DEPLOY_FIELD_MAX_LENGTH,
  DEPLOY_REPORT_MAX_PACKAGES,
  DEPLOYS_ARE_TRUTH_DAYS,
  MS_PER_DAY,
  NPM_REGISTRY_HOSTS,
  PACKAGE_ECOSYSTEMS,
  SOURCE_HOST_MAX_LENGTH,
  SYNC_SOURCE,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {appDependencies, appNoticeMatches, changeLogEntries, deployReports, notices} from '@/lib/db/schema';
import {lockActiveApp} from './app-scope';
import {recordFacts, recordPackageFacts} from './change-log';
import {dependencyName, dependencyVersion} from './dependencies';
import {checkAfterDeploy} from './dependency-health';
import {applyPackages, comparePackages, type ImportedPackage} from './dependency-import';
import {NotFoundError, ValidationError} from './errors';
import {applyIndirectPackages, compareIndirectPackages, indirectVersionsOf, recordIndirectChange} from './indirect-packages';
import {packageKey, type IndirectPackage} from './lockfile-tree';
import {isSourceHost} from './package-origin';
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
  /** [150] The branch the build came from; null when the report named none. */
  branch: string | null;
  packageCount: number;
  receivedAt: Date;
  /** What the report changed, counted from its facts. */
  changes: {added: number; removed: number; changed: number; noticesResolved: number};
};

/**
 * [130] `indirect` is the report's optional list of indirect runtime packages: null when it sent none (an action from
 * before [130]), which leaves the app's indirect packages as they are.
 */
type ValidReport = {buildId: string; environment: string; component: string; commit: string; branch: string | null; packages: ImportedPackage[]; indirect: IndirectPackage[] | null};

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

/**
 * [150] The optional branch, kept only when it is a plain branch name App Register can show. Anything else (left out,
 * empty, or a name git allows but the pattern does not) is recorded as none: a branch never refuses a report.
 */
function branchName(value: unknown): string | null {
  return typeof value === 'string' && BRANCH_NAME_PATTERN.test(value) ? value : null;
}

/**
 * [157] A package's optional `sourceHost`: left out keeps what is known, null is the npm registry, and anything else must
 * be a plain host name (lower case, no scheme, port, path or credentials) of at most SOURCE_HOST_MAX_LENGTH characters.
 * A host of the npm registry itself is stored as null, as a lockfile's is: such a package is no package from elsewhere.
 */
function sourceHostField(value: unknown, name: string): string | null | undefined {
  if (value === undefined || value === null) {
    return value;
  }
  if (!isSourceHost(value)) {
    throw new ValidationError(`sourceHost of ${name}: a lower-case host name of at most ${SOURCE_HOST_MAX_LENGTH} characters, such as cdn.example.com, or null`);
  }
  return NPM_REGISTRY_HOSTS.includes(value) ? null : value;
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
  const sourceHost = sourceHostField(item.sourceHost, name);
  return {name, currentVersion, isDev: false, ...(sourceHost === undefined ? {} : {sourceHost})};
}

/** A list of npm package names (the direct packages that bring one in), or a 400. */
function viaNames(value: unknown, name: string): string[] {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value) || value.length > INDIRECT_VIA_MAX || !value.every((item) => typeof item === 'string' && isNpmPackageName(item))) {
    throw new ValidationError(`via of ${name}: a list of at most ${INDIRECT_VIA_MAX} npm package names`);
  }
  return [...new Set(value as string[])];
}

/**
 * [130] The optional `indirectPackages` list: each {ecosystem, name, version, via?, viaCount?}, held to the same rules
 * as `packages`, at most DEPLOY_REPORT_MAX_PACKAGES. One that is also a direct package at the same version counts once,
 * as direct. Null when the report has no such list.
 */
function reportedIndirect(value: unknown, direct: ImportedPackage[]): IndirectPackage[] | null {
  if (value === undefined) {
    return null;
  }
  if (!Array.isArray(value)) {
    throw new ValidationError('indirectPackages: a list of {ecosystem, name, version, via}');
  }
  if (value.length > DEPLOY_REPORT_MAX_PACKAGES) {
    throw new ValidationError(`indirectPackages: at most ${DEPLOY_REPORT_MAX_PACKAGES} in one report; nothing was recorded`);
  }
  const directKeys = new Set(direct.map((item) => packageKey(item.name, item.currentVersion)));
  const byKey = new Map<string, IndirectPackage>();
  for (const item of value) {
    const {name, currentVersion: version, sourceHost} = reportedPackage(item);
    const via = viaNames((item as Record<string, unknown>).via, name);
    const viaCount = (item as Record<string, unknown>).viaCount ?? via.length;
    if (!Number.isInteger(viaCount) || (viaCount as number) < via.length || (viaCount as number) > DEPLOY_REPORT_MAX_PACKAGES) {
      throw new ValidationError(`viaCount of ${name}: a whole number, at least the length of via`);
    }
    const key = packageKey(name, version);
    if (byKey.has(key)) {
      throw new ValidationError(`"${name}" ${version} is listed twice in indirectPackages`);
    }
    if (!directKeys.has(key)) {
      byKey.set(key, {name, version, via, viaCount: viaCount as number, ...(sourceHost === undefined ? {} : {sourceHost})});
    }
  }
  return [...byKey.values()];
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
    branch: branchName(body.branch),
    packages: [...byName.values()],
    indirect: reportedIndirect(body.indirectPackages, [...byName.values()]),
  };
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
    await tx.insert(deployReports).values({id, workspaceId, appId, buildId: report.buildId, environment: report.environment, component: report.component, commitSha: report.commit, branch: report.branch, packageCount: report.packages.length, receivedAt: now});
    const deploy = {isAddOnly: options.isAddOnly, deployComponent: report.component};
    const changeSource = {source: SYNC_SOURCE.deployReport, buildId: report.buildId, deployReportId: id, occurredAt: now};
    if (isProduction) {
      await applyPackages(tx, workspaceId, appId, report.packages, {...deploy, changeSource});
    } else {
      // Another environment: what it runs differently from production is recorded, and nothing changes.
      await recordPackageFacts(tx, workspaceId, appId, await comparePackages(tx, workspaceId, appId, report.packages, deploy), changeSource);
    }
    // [130] Its indirect packages, when it sent them: one line in the change log, never one fact per package.
    if (report.indirect !== null) {
      const changed = isProduction
        ? await applyIndirectPackages(tx, workspaceId, appId, report.indirect, deploy, now)
        : await compareIndirectPackages(tx, workspaceId, appId, report.indirect, deploy);
      await recordIndirectChange(tx, workspaceId, appId, changed, changeSource);
    }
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
  const isIndirectMoved = await hasFact(db, workspaceId, deployReportId, CHANGE_KIND.indirectPackagesChanged);
  const before = isIndirectMoved ? await openIndirectMatches(db, workspaceId, report.appId) : [];
  const resolved = await checkAfterDeploy(db, workspaceId, report.appId);
  const moved = await db
    .select()
    .from(changeLogEntries)
    .where(and(eq(changeLogEntries.workspaceId, workspaceId), eq(changeLogEntries.deployReportId, deployReportId), inArray(changeLogEntries.kind, [CHANGE_KIND.packageChanged, CHANGE_KIND.packageRemoved])));
  const byName = new Map(moved.map((fact) => [fact.subject.toLowerCase(), fact]));
  // An indirect advisory the check closed records its own fact, so it is never counted again as a direct one.
  const indirectClosed = new Set<string>();
  if (isIndirectMoved) {
    // A direct package this build changed or removed (its match is on the version it had) records its own facts below,
    // so it is never counted again as an indirect one; an indirect package of the same name at another version is.
    const isDirectMove = (match: OpenMatch) => match.version !== null && byName.get(match.component.toLowerCase())?.fromValue === match.version;
    const after = await openIndirectMatches(db, workspaceId, report.appId);
    const closed = await recordIndirectAdvisoryFacts(db, workspaceId, report, before.filter((match) => !isDirectMove(match)), after.filter((match) => !isDirectMove(match)));
    closed.forEach((match) => indirectClosed.add(matchKey(match)));
  }
  await recordFacts(
    db,
    workspaceId,
    resolved.flatMap((match) => {
      const {noticeId, component} = match;
      const fact = indirectClosed.has(matchKey(match)) ? undefined : byName.get(component.toLowerCase());
      return fact
        ? [{appId: report.appId, source: SYNC_SOURCE.deployReport, kind: CHANGE_KIND.noticeResolved, subject: fact.subject, fromValue: fact.fromValue, toValue: fact.toValue, buildId: report.buildId, deployReportId, noticeId, occurredAt: new Date()}]
        : [];
    }),
  );
}

async function hasFact(db: AppDatabase, workspaceId: string, deployReportId: string, kind: ChangeKind): Promise<boolean> {
  const [row] = await db
    .select({id: changeLogEntries.id})
    .from(changeLogEntries)
    .where(and(eq(changeLogEntries.workspaceId, workspaceId), eq(changeLogEntries.deployReportId, deployReportId), eq(changeLogEntries.kind, kind)))
    .limit(1);
  return row !== undefined;
}

type OpenMatch = {noticeId: string; component: string; version: string | null; externalId: string | null};

const matchKey = (match: {noticeId: string; component: string}) => `${match.noticeId}:${match.component.toLowerCase()}`;

/**
 * [130] The app's open counted OSV notice matches (Critical, High, or unrated) on versions that are not a direct
 * dependency's now: its indirect packages' advisories, as the last notice sync left them, including one whose name is
 * also a direct package at another version. A direct package the deploy just changed or removed (its match is on the
 * version it had) is among them; the caller leaves those out.
 */
async function openIndirectMatches(db: AppDatabase, workspaceId: string, appId: string): Promise<OpenMatch[]> {
  return db
    .select({noticeId: appNoticeMatches.noticeId, component: appNoticeMatches.component, version: appNoticeMatches.version, externalId: notices.externalId})
    .from(appNoticeMatches)
    .innerJoin(notices, eq(notices.id, appNoticeMatches.noticeId))
    .where(
      and(
        eq(appNoticeMatches.workspaceId, workspaceId),
        eq(appNoticeMatches.appId, appId),
        isNull(appNoticeMatches.resolvedAt),
        eq(notices.source, NOTICE_SOURCE.osv),
        inArray(notices.severity, COUNTED_INDIRECT_SEVERITIES),
        sql`not exists (select 1 from ${appDependencies} d where d.app_id = ${appId} and lower(d.name) = lower(${appNoticeMatches.component}) and d.current_version = ${appNoticeMatches.version})`,
      ),
    );
}

/**
 * [130] After a production deploy that moved indirect packages: a fact for each counted advisory on them that
 * the follow-up check closed (`notice_resolved`) or newly found (`advisory_found`), naming the build. Answers the
 * matches it recorded closed.
 */
async function recordIndirectAdvisoryFacts(db: AppDatabase, workspaceId: string, report: DeployReportView, before: OpenMatch[], after: OpenMatch[]): Promise<OpenMatch[]> {
  const [wasOpen, isOpen] = [new Set(before.map(matchKey)), new Set(after.map(matchKey))];
  const base = {appId: report.appId, source: SYNC_SOURCE.deployReport, buildId: report.buildId, deployReportId: report.id, occurredAt: new Date()};
  const closed = before.filter((match) => !isOpen.has(matchKey(match)));
  // What runs now: the versions installed under that name, or none when the build no longer brings it in.
  const versionsNow = await indirectVersionsOf(db, workspaceId, report.appId, closed.map((match) => match.component));
  await recordFacts(db, workspaceId, [
    ...closed.map((match) => ({...base, kind: CHANGE_KIND.noticeResolved, subject: match.component, fromValue: match.version, toValue: versionsNow.get(match.component.toLowerCase()) ?? null, noticeId: match.noticeId})),
    ...after.filter((match) => !wasOpen.has(matchKey(match))).map((match) => ({...base, kind: CHANGE_KIND.advisoryFound, subject: match.component, fromValue: match.version, toValue: match.externalId, noticeId: match.noticeId})),
  ]);
  return closed;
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

/** [155] Whether the app has a production deploy report of this build: a GitHub deployment read again is not read further. */
export async function hasProductionDeployReport(db: AppDatabase, workspaceId: string, appId: string, buildId: string): Promise<boolean> {
  const [row] = await db
    .select({id: deployReports.id})
    .from(deployReports)
    .where(and(eq(deployReports.workspaceId, workspaceId), eq(deployReports.appId, appId), eq(deployReports.buildId, buildId), eq(deployReports.environment, DEPLOY_ENVIRONMENT_PRODUCTION)))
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
    branch: row.branch,
    packageCount: row.packageCount,
    receivedAt: row.receivedAt,
    changes: {added: count(CHANGE_KIND.packageAdded), removed: count(CHANGE_KIND.packageRemoved), changed: count(CHANGE_KIND.packageChanged), noticesResolved: count(CHANGE_KIND.noticeResolved)},
  };
}
