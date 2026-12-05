import {sql} from 'drizzle-orm';
import {SOURCE_NOT_READ} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {appDependencies, appHosting, apps} from '@/lib/db/schema';
import {timeLeft} from '@/lib/source-read';
import {dependencyLastTried, refreshWorkspaceDependencyHealth, type RefreshSummary as DependencyRefreshSummary} from './dependency-health';
import {hasHostingToCheck, refreshWorkspaceHostingHealth, type RefreshOptions, type RefreshSummary as HostingRefreshSummary} from './hosting-monitor';
import {endExpiredSnoozes} from './notice-actions';
import {syncWorkspaceNotices} from './notices';
import type {PackageSources} from './package-sources';
import {listWorkspaceIdsStalestFirst} from './workspaces';

/**
 * What the scheduled job gets back: one summary per check; [110] `hosting` is "notRead" when the deadline came before
 * the hosting check and there were rows to check.
 */
export type WorkspaceRefresh = {
  dependencies: DependencyRefreshSummary & {apps: number; notRead: number};
  hosting: HostingRefreshSummary | typeof SOURCE_NOT_READ;
};

/**
 * Test seams: fake sources for each check. `deadline`: [110] the daily job call's; past it no source is asked, and
 * what was not checked keeps what it had.
 */
export type WorkspaceRefreshOptions = {packageSources?: PackageSources; hosting?: RefreshOptions; deadline?: Date};

/**
 * Runs both workspace checks, dependencies first, then hosting. Each check
 * already survives a failing source on its own, so one never stops the other.
 */
export async function refreshWorkspaceHealth(
  db: AppDatabase,
  workspaceId: string,
  options: WorkspaceRefreshOptions = {},
): Promise<WorkspaceRefresh> {
  // [33] The checks record no score of their own: the daily run records each app's score once, at its end, so a
  // change that dates brought overnight is never blamed on whichever check ran first.
  const dependencies = await refreshWorkspaceDependencyHealth(db, workspaceId, options.packageSources, null, options.deadline);
  const hosting = await refreshHostingInTime(db, workspaceId, options);
  // Every active app's notices follow what both checks stored (also ages end-of-support dates daily), then its score is recorded.
  await syncWorkspaceNotices(db, workspaceId, options.hosting?.now);
  // Snoozes whose date has come go back to new, with an audit event each.
  await endExpiredSnoozes(db, workspaceId, options.hosting?.now);
  return {dependencies, hosting};
}

/** [110] The hosting check, unless the call's deadline came first: then "notRead" when there were rows to check. */
async function refreshHostingInTime(db: AppDatabase, workspaceId: string, options: WorkspaceRefreshOptions): Promise<WorkspaceRefresh['hosting']> {
  const budgetMs = timeLeft(options.deadline);
  if (budgetMs !== 0) {
    return refreshWorkspaceHostingHealth(db, workspaceId, {...options.hosting, scoreCause: null, budgetMs});
  }
  return (await hasHostingToCheck(db, workspaceId)) ? SOURCE_NOT_READ : {apps: 0, hosting: 0, failedSources: [], notRead: 0};
}

/**
 * [110] The order the daily job's health refresh takes the workspaces in: least recently tried first, over the
 * dependency and hosting rows of active apps (a hosting row's check time is set on every try). A workspace with none
 * goes first: it still has daily work here (notices, scores, snoozes) and makes no outbound call, so a workspace too big
 * for one call can never keep it waiting.
 */
export function listWorkspaceIdsByHealthStaleness(db: AppDatabase): Promise<string[]> {
  return listWorkspaceIdsStalestFirst(
    db,
    sql`select ${appDependencies.workspaceId} as workspace_id, ${dependencyLastTried} as done_at
        from ${appDependencies} join ${apps} on ${apps.id} = ${appDependencies.appId} and ${apps.archivedAt} is null
        union all
        select ${appHosting.workspaceId}, ${appHosting.healthCheckedAt}
        from ${appHosting} join ${apps} on ${apps.id} = ${appHosting.appId} and ${apps.archivedAt} is null`,
    {isEmptyFirst: true},
  );
}
