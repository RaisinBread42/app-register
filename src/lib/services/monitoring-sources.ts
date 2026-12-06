import {and, eq, inArray, isNull, sql} from 'drizzle-orm';
import {
  DEPENDENCY_CHECK_ERROR,
  END_OF_SUPPORT_SOURCE,
  MONITORING_SOURCE_ID,
  MONITORING_SOURCE_STATUS,
  NPM_REGISTRY_URL,
  OSV_API_URL,
  type MonitoringSourceStatus,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {appDependencies, appHosting, apps} from '@/lib/db/schema';
import {HOSTING_CATALOG, feedSourceId, findProvider, type StatusFeed} from '@/lib/hosting-catalog';
import {usesEndOfLife} from './hosting-monitor';
import {listSourceChecks, type SourceCheck} from './source-checks';

export type MonitoringSource = {
  id: string;
  name: string;
  monitors: string;
  status: MonitoringSourceStatus;
  /** When it last answered. */
  lastRefreshedAt: string | null;
  /** [31] When it was last asked, and why that attempt failed (null when it answered or was never asked). */
  lastAttemptAt: string | null;
  lastError: string | null;
  /** The active apps whose findings come from it. */
  appNames: string[];
  url: string;
};

/**
 * Every outside source the app actually calls for dependency and hosting
 * monitoring. Each source gets its own status from the facts stored for it:
 * - reachable: evidence of a successful answer from that source
 * - unavailable: checks that involve it have only failed
 * - configured: wired and keyless, but nothing has been checked yet
 * Nothing unimplemented is listed. [103] Given `appIds`, only those applications count (a legal entity's).
 */
export async function listMonitoringSources(
  db: AppDatabase,
  workspaceId: string,
  appIds?: string[],
): Promise<MonitoringSource[]> {
  const onlyThese = appIds === undefined ? [] : [appIds.length > 0 ? inArray(apps.id, appIds) : sql`false`];
  const deps = await db
    .select({
      appName: apps.name,
      latestVersion: appDependencies.latestVersion,
      checkedAt: appDependencies.checkedAt,
      checkError: appDependencies.checkError,
    })
    .from(appDependencies)
    .innerJoin(apps, eq(apps.id, appDependencies.appId))
    .where(and(eq(appDependencies.workspaceId, workspaceId), isNull(apps.archivedAt), ...onlyThese));

  const hosting = await db
    .select({
      appName: apps.name,
      provider: appHosting.provider,
      service: appHosting.service,
      version: appHosting.version,
      runtime: appHosting.runtime,
      runtimeVersion: appHosting.runtimeVersion,
      endOfSupportSource: appHosting.endOfSupportSource,
      healthError: appHosting.healthError,
      lastGoodCheckAt: appHosting.lastGoodCheckAt,
    })
    .from(appHosting)
    .innerJoin(apps, eq(apps.id, appHosting.appId))
    .where(and(eq(appHosting.workspaceId, workspaceId), isNull(apps.archivedAt), ...onlyThese));
  const checks = await listSourceChecks(db, workspaceId);
  const names = (rows: {appName: string}[]) => [...new Set(rows.map((row) => row.appName))].sort();

  // When each source last answered, as the rows tell it: checkedAt and lastGoodCheckAt are only written when every source asked answered.
  const dependencyLast = maxIso(deps.map((row) => row.checkedAt));
  const endOfLifeRows = hosting.filter(usesEndOfLife);

  const npmAnswered = deps.some((row) => row.latestVersion !== null || row.checkedAt !== null);
  const npmFailed = deps.some(
    (row) =>
      row.checkError === DEPENDENCY_CHECK_ERROR.unavailable ||
      row.checkError === DEPENDENCY_CHECK_ERROR.notFound,
  );
  const osvSucceeded = deps.some((row) => row.checkedAt !== null && row.checkError === null);
  const osvFailed = deps.some((row) => row.checkError === DEPENDENCY_CHECK_ERROR.unavailable);

  const eolAnswered = hosting.some(
    (row) => row.endOfSupportSource === END_OF_SUPPORT_SOURCE.endOfLifeDate,
  );
  const eolFailed = hosting.some(
    (row) => row.healthError !== null && /endoflife/i.test(row.healthError),
  );

  const sources: MonitoringSource[] = [
    {
      id: MONITORING_SOURCE_ID.npmRegistry,
      name: 'npm registry',
      monitors: 'Latest package versions for application dependencies',
      status: statusOf(npmAnswered, npmFailed && !npmAnswered),
      lastRefreshedAt: dependencyLast,
      ...NOT_RECORDED,
      appNames: names(deps),
      url: NPM_REGISTRY_URL,
    },
    {
      id: MONITORING_SOURCE_ID.osv,
      name: 'OSV.dev',
      monitors: 'Known advisories for package versions',
      status: statusOf(osvSucceeded, osvFailed && !osvSucceeded),
      lastRefreshedAt: dependencyLast,
      ...NOT_RECORDED,
      appNames: names(deps),
      url: OSV_API_URL,
    },
    {
      id: MONITORING_SOURCE_ID.endOfLifeDate,
      name: END_OF_SUPPORT_SOURCE.endOfLifeDate,
      monitors: 'End-of-support dates for hosting services and runtimes',
      status: statusOf(eolAnswered, eolFailed && !eolAnswered),
      lastRefreshedAt: maxIso(endOfLifeRows.map((row) => row.lastGoodCheckAt)),
      ...NOT_RECORDED,
      appNames: names(endOfLifeRows),
      url: 'https://endoflife.date',
    },
  ];

  for (const feed of uniqueStatusFeeds()) {
    const provider = providerNameFor(feed);
    // Rows checked against this feed: their provider, or any name the catalog knows it by, uses it.
    const feedRows = hosting.filter((row) => findProvider(row.provider ?? '')?.statusFeed?.url === feed.url);
    const feedFailed = feedRows.some((row) => row.healthError !== null && feedErrorMentions(row.healthError, feed, provider));
    const feedOk = feedRows.some((row) => row.lastGoodCheckAt !== null && row.healthError === null);
    sources.push({
      id: feedSourceId(feed),
      name: feed.name,
      monitors: `Open incidents and maintenance for ${provider}`,
      status: statusOf(feedOk && !feedFailed, feedFailed),
      lastRefreshedAt: maxIso(feedRows.map((row) => row.lastGoodCheckAt)),
      ...NOT_RECORDED,
      appNames: names(feedRows),
      url: feed.page,
    });
  }

  return sources.map((source) => withStoredCheck(source, checks.get(source.id)));
}

/**
 * The source as its stored check tells it ([31]): reachable when its latest attempt
 * answered, unavailable when it failed. A source never recorded keeps what the
 * findings suggest, and so does its last answer time until a recorded check answers
 * (readings taken before checks were stored still count).
 */
function withStoredCheck(source: MonitoringSource, check: SourceCheck | undefined): MonitoringSource {
  if (!check) {
    return source;
  }
  const lastFailed = check.lastError !== null && (!check.lastSuccessAt || check.lastAttemptAt > check.lastSuccessAt);
  return {
    ...source,
    status: lastFailed ? MONITORING_SOURCE_STATUS.unavailable : MONITORING_SOURCE_STATUS.reachable,
    lastRefreshedAt: check.lastSuccessAt?.toISOString() ?? source.lastRefreshedAt,
    lastAttemptAt: check.lastAttemptAt.toISOString(),
    lastError: lastFailed ? check.lastError : null,
  };
}

const NOT_RECORDED = {lastAttemptAt: null, lastError: null};

function statusOf(succeeded: boolean, failedOnly: boolean): MonitoringSourceStatus {
  if (succeeded) {
    return MONITORING_SOURCE_STATUS.reachable;
  }
  if (failedOnly) {
    return MONITORING_SOURCE_STATUS.unavailable;
  }
  return MONITORING_SOURCE_STATUS.configured;
}

function feedErrorMentions(healthError: string, feed: StatusFeed, provider: string): boolean {
  const haystack = healthError.toLowerCase();
  return haystack.includes(feed.name.toLowerCase()) || haystack.includes(provider.toLowerCase());
}

function uniqueStatusFeeds(): StatusFeed[] {
  const seen = new Set<string>();
  const feeds: StatusFeed[] = [];
  for (const provider of HOSTING_CATALOG) {
    if (!provider.statusFeed || seen.has(provider.statusFeed.url)) {
      continue;
    }
    seen.add(provider.statusFeed.url);
    feeds.push(provider.statusFeed);
  }
  return feeds;
}

function providerNameFor(feed: StatusFeed): string {
  const provider = HOSTING_CATALOG.find((entry) => entry.statusFeed?.url === feed.url);
  return provider?.name ?? feed.name;
}

function maxIso(values: (Date | null)[]): string | null {
  let latest: Date | null = null;
  for (const value of values) {
    if (value && (!latest || value.getTime() > latest.getTime())) {
      latest = value;
    }
  }
  return latest ? latest.toISOString() : null;
}

