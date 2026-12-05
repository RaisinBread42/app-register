import {sql} from 'drizzle-orm';
import {DEPENDENCY_CHECK_ERROR, SOURCE_NOT_READ} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {appDependencies, appHosting, apps} from '@/lib/db/schema';
import {timeLeft} from '@/lib/source-read';
import {refreshWorkspaceDependencyHealth, type RefreshSummary as DependencyRefreshSummary} from './dependency-health';
import {refreshWorkspaceHostingHealth, type RefreshOptions, type RefreshSummary as HostingRefreshSummary} from './hosting-monitor';
import {endExpiredSnoozes} from './notice-actions';
import {syncWorkspaceNotices} from './notices';
import type {PackageSources} from './package-sources';
import {listWorkspaceIdsStalestFirst} from './workspaces';

/** What the scheduled job gets back: one summary per check; [110] `hosting` is "notRead" when the deadline came first. */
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
  const hostingTime = timeLeft(options.deadline);
  const hosting =
    hostingTime === 0 ? SOURCE_NOT_READ : await refreshWorkspaceHostingHealth(db, workspaceId, {...options.hosting, scoreCause: null, budgetMs: hostingTime});
  // Every active app's notices follow what both checks stored (also ages end-of-support dates daily), then its score is recorded.
  await syncWorkspaceNotices(db, workspaceId, options.hosting?.now);
  // Snoozes whose date has come go back to new, with an audit event each.
  await endExpiredSnoozes(db, workspaceId, options.hosting?.now);
  return {dependencies, hosting};
}

/**
 * [110] The order the daily job's health refresh takes the workspaces in: least recently checked first, over the
 * dependency and hosting rows of active apps. A package npm does not know never gets a check time, so it is left out.
 */
export function listWorkspaceIdsByHealthStaleness(db: AppDatabase): Promise<string[]> {
  return listWorkspaceIdsStalestFirst(
    db,
    sql`select ${appDependencies.workspaceId} as workspace_id, ${appDependencies.checkedAt} as done_at
        from ${appDependencies} join ${apps} on ${apps.id} = ${appDependencies.appId} and ${apps.archivedAt} is null
        where ${appDependencies.checkError} is distinct from ${DEPENDENCY_CHECK_ERROR.notFound}
        union all
        select ${appHosting.workspaceId}, ${appHosting.healthCheckedAt}
        from ${appHosting} join ${apps} on ${apps.id} = ${appHosting.appId} and ${apps.archivedAt} is null`,
  );
}
