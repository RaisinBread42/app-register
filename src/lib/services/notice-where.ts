import {and, desc, eq, inArray, isNotNull, sql} from 'drizzle-orm';
import {
  ADVISORY_SOURCE,
  BRANCH_NAME_PATTERN,
  DEPLOY_ENVIRONMENT_PRODUCTION,
  INDIRECT_VERSIONS_SEPARATOR,
  REPOSITORY_FIX,
  type RepositoryFix,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {
  appDependencies,
  appIndirectPackages,
  appRepositories,
  appRepositoryPackages,
  dependencyAdvisories,
  deployReports,
  indirectPackageAdvisories,
} from '@/lib/db/schema';
import {isAtLeast} from './package-versions';

/**
 * [150] Where a dependency advisory's affected version runs, and whether the linked repository already has a fix:
 * worked out on read from the app's latest production deploy report and its repository's last read, never stored.
 */
export type WhereItRuns = {
  /** The newest production deploy report of the package's deploy component when known, else the app's newest; null with none. */
  deploy: {environment: string; branch: string | null; commit: string; deployedAt: Date} | null;
  /** What the repository's last read has of the package; null when no read recorded its lockfile's versions. */
  repository: {branch: string | null; readAt: Date; versions: string[]; fix: RepositoryFix} | null;
  /** [157] The host the affected version was downloaded from when not the npm registry; null for the registry or not known. */
  sourceHost: string | null;
};

/** One notice match to answer for: `key` is the caller's (the match id). */
export type WhereQuestion = {key: string; appId: string; component: string; version: string | null; advisoryId: string};

/**
 * What the repository has against what is affected: the affected version itself (`same`), not the package (`gone`),
 * only versions at or above the highest fixed version OSV lists over every affected range (`fixed`), or something
 * App Register cannot confirm fixes it (`other`): a version past one range's fix can sit in a later range.
 */
export function repositoryFix(affected: string[], inRepository: string[], fixedVersions: string[]): RepositoryFix {
  if (inRepository.length === 0) {
    return REPOSITORY_FIX.gone;
  }
  if (inRepository.some((version) => affected.includes(version))) {
    return REPOSITORY_FIX.same;
  }
  const isFixed = fixedVersions.length > 0 && inRepository.every((version) => fixedVersions.every((fixed) => isAtLeast(version, fixed)));
  return isFixed ? REPOSITORY_FIX.fixed : REPOSITORY_FIX.other;
}

/** A branch name shown only when it is a plain one: a code host's or a report's text could be anything. */
const plainBranch = (branch: string | null) => (branch !== null && BRANCH_NAME_PATTERN.test(branch) ? branch : null);
const lower = (name: string) => name.toLowerCase();
const nameKey = (appId: string, name: string) => `${appId}:${lower(name)}`;
const advisoryKey = (appId: string, name: string, advisoryId: string) => `${nameKey(appId, name)}:${advisoryId}`;

/** The answer for each question, by its key. */
export async function whereItRuns(db: AppDatabase, workspaceId: string, questions: WhereQuestion[]): Promise<Map<string, WhereItRuns>> {
  if (questions.length === 0) {
    return new Map();
  }
  const appIds = [...new Set(questions.map((question) => question.appId))];
  const names = [...new Set(questions.map((question) => lower(question.component)))];
  const advisoryIds = [...new Set(questions.map((question) => question.advisoryId))];
  const [deploys, components, repositories, versions, fixes, hosts] = await Promise.all([
    latestProductionDeploys(db, workspaceId, appIds),
    deployComponents(db, workspaceId, appIds, names),
    readRepositories(db, workspaceId, appIds),
    repositoryVersions(db, workspaceId, appIds, names),
    fixedVersions(db, workspaceId, appIds, advisoryIds),
    sourceHosts(db, workspaceId, appIds, names),
  ]);
  return new Map(
    questions.map((question) => {
      const repository = repositories.get(question.appId);
      const affected = question.version?.split(INDIRECT_VERSIONS_SEPARATOR) ?? [];
      const inRepository = versions.get(nameKey(question.appId, question.component)) ?? [];
      const fixed = fixes.get(advisoryKey(question.appId, question.component, question.advisoryId)) ?? [];
      return [
        question.key,
        {
          deploy: deploys.get(`${question.appId}:${components.get(nameKey(question.appId, question.component))}`) ?? deploys.get(question.appId) ?? null,
          repository: repository ? {...repository, versions: inRepository, fix: repositoryFix(affected, inRepository, fixed)} : null,
          // Only the copy at the match's own version: another copy of the name may come from elsewhere.
          sourceHost: (hosts.get(nameKey(question.appId, question.component)) ?? []).find((host) => affected.includes(host.version))?.host ?? null,
        },
      ];
    }),
  );
}

/**
 * The newest production deploy report of each app's deploy components, by `appId:component`, and each app's newest
 * of all, by `appId`.
 */
async function latestProductionDeploys(db: AppDatabase, workspaceId: string, appIds: string[]): Promise<Map<string, NonNullable<WhereItRuns['deploy']>>> {
  const rows = await db
    .selectDistinctOn([deployReports.appId, deployReports.component], {
      appId: deployReports.appId,
      component: deployReports.component,
      environment: deployReports.environment,
      branch: deployReports.branch,
      commit: deployReports.commitSha,
      deployedAt: deployReports.receivedAt,
    })
    .from(deployReports)
    .where(and(eq(deployReports.workspaceId, workspaceId), inArray(deployReports.appId, appIds), eq(deployReports.environment, DEPLOY_ENVIRONMENT_PRODUCTION)))
    .orderBy(deployReports.appId, deployReports.component, desc(deployReports.receivedAt));
  const deploys = new Map<string, NonNullable<WhereItRuns['deploy']>>();
  for (const {appId, component, ...row} of rows) {
    const deploy = {...row, branch: plainBranch(row.branch)};
    deploys.set(`${appId}:${component}`, deploy);
    const newest = deploys.get(appId);
    if (!newest || newest.deployedAt < deploy.deployedAt) deploys.set(appId, deploy);
  }
  return deploys;
}

/** The deploy component whose production report last listed each asked-for package, direct or indirect, by app and name. */
async function deployComponents(db: AppDatabase, workspaceId: string, appIds: string[], names: string[]): Promise<Map<string, string>> {
  const [direct, indirect] = await Promise.all(
    [appDependencies, appIndirectPackages].map((table) =>
      db
        .select({appId: table.appId, name: table.name, component: table.deployComponent})
        .from(table)
        .where(and(eq(table.workspaceId, workspaceId), inArray(table.appId, appIds), inArray(sql`lower(${table.name})`, names), isNotNull(table.deployComponent))),
    ),
  );
  return new Map([...indirect, ...direct].map((row) => [nameKey(row.appId, row.name), row.component!]));
}

/** [157] The asked-for packages, direct and indirect, downloaded from outside the npm registry: each version's host, by app and name. */
async function sourceHosts(db: AppDatabase, workspaceId: string, appIds: string[], names: string[]): Promise<Map<string, {version: string; host: string}[]>> {
  const [direct, indirect] = await Promise.all([
    db
      .select({appId: appDependencies.appId, name: appDependencies.name, version: appDependencies.currentVersion, host: appDependencies.sourceHost})
      .from(appDependencies)
      .where(and(eq(appDependencies.workspaceId, workspaceId), inArray(appDependencies.appId, appIds), inArray(sql`lower(${appDependencies.name})`, names), isNotNull(appDependencies.sourceHost))),
    db
      .select({appId: appIndirectPackages.appId, name: appIndirectPackages.name, version: appIndirectPackages.version, host: appIndirectPackages.sourceHost})
      .from(appIndirectPackages)
      .where(and(eq(appIndirectPackages.workspaceId, workspaceId), inArray(appIndirectPackages.appId, appIds), inArray(sql`lower(${appIndirectPackages.name})`, names), isNotNull(appIndirectPackages.sourceHost))),
  ]);
  const hosts = new Map<string, {version: string; host: string}[]>();
  for (const row of [...direct, ...indirect]) {
    const key = nameKey(row.appId, row.name);
    hosts.set(key, [...(hosts.get(key) ?? []), {version: row.version, host: row.host!}]);
  }
  return hosts;
}

/** Each app whose repository's last read recorded its lockfile's versions: the branch read and when. */
async function readRepositories(db: AppDatabase, workspaceId: string, appIds: string[]): Promise<Map<string, {branch: string | null; readAt: Date}>> {
  const rows = await db
    .select({appId: appRepositories.appId, branch: appRepositories.defaultBranch, readAt: appRepositories.syncedAt})
    .from(appRepositories)
    .where(
      and(
        eq(appRepositories.workspaceId, workspaceId),
        inArray(appRepositories.appId, appIds),
        isNotNull(appRepositories.syncedAt),
        sql`exists (select 1 from ${appRepositoryPackages} p where p.app_id = ${appRepositories.appId})`,
      ),
    );
  return new Map(rows.map(({appId, branch, readAt}) => [appId, {branch: plainBranch(branch), readAt: readAt!}]));
}

/** The repository's versions of each asked-for package, by app and name. */
async function repositoryVersions(db: AppDatabase, workspaceId: string, appIds: string[], names: string[]): Promise<Map<string, string[]>> {
  const rows = await db
    .select({appId: appRepositoryPackages.appId, name: appRepositoryPackages.name, version: appRepositoryPackages.version})
    .from(appRepositoryPackages)
    .where(and(eq(appRepositoryPackages.workspaceId, workspaceId), inArray(appRepositoryPackages.appId, appIds), inArray(sql`lower(${appRepositoryPackages.name})`, names)))
    .orderBy(appRepositoryPackages.version);
  return groupBy(rows.map((row) => [nameKey(row.appId, row.name), row.version]));
}

/** The highest fixed version OSV gave for each advisory on the app's package (direct or indirect), by app, name and advisory. */
async function fixedVersions(db: AppDatabase, workspaceId: string, appIds: string[], advisoryIds: string[]): Promise<Map<string, string[]>> {
  const [direct, indirect] = await Promise.all([
    db
      .select({appId: appDependencies.appId, name: appDependencies.name, advisoryId: dependencyAdvisories.advisoryId, fixed: dependencyAdvisories.highestFixedVersion})
      .from(dependencyAdvisories)
      .innerJoin(appDependencies, eq(appDependencies.id, dependencyAdvisories.dependencyId))
      .where(
        and(
          eq(dependencyAdvisories.workspaceId, workspaceId),
          inArray(appDependencies.appId, appIds),
          eq(dependencyAdvisories.source, ADVISORY_SOURCE.osv),
          inArray(dependencyAdvisories.advisoryId, advisoryIds),
          isNotNull(dependencyAdvisories.highestFixedVersion),
        ),
      ),
    db
      .select({appId: appIndirectPackages.appId, name: appIndirectPackages.name, advisoryId: indirectPackageAdvisories.advisoryId, fixed: indirectPackageAdvisories.highestFixedVersion})
      .from(indirectPackageAdvisories)
      .innerJoin(appIndirectPackages, eq(appIndirectPackages.id, indirectPackageAdvisories.packageId))
      .where(
        and(
          eq(indirectPackageAdvisories.workspaceId, workspaceId),
          inArray(appIndirectPackages.appId, appIds),
          inArray(indirectPackageAdvisories.advisoryId, advisoryIds),
          isNotNull(indirectPackageAdvisories.highestFixedVersion),
        ),
      ),
  ]);
  return groupBy([...direct, ...indirect].map((row) => [advisoryKey(row.appId, row.name, row.advisoryId), row.fixed!]));
}

function groupBy(pairs: [string, string][]): Map<string, string[]> {
  const grouped = new Map<string, string[]>();
  for (const [key, value] of pairs) {
    const list = grouped.get(key) ?? [];
    if (!list.includes(value)) list.push(value);
    grouped.set(key, list);
  }
  return grouped;
}
