import type {AppDatabase} from '@/lib/db/client';
import {timeLeft} from '@/lib/source-read';
import {refreshWorkspaceDependencyHealth, type RefreshSummary as DependencyRefreshSummary} from './dependency-health';
import {refreshWorkspaceHostingHealth, type RefreshOptions, type RefreshSummary as HostingRefreshSummary} from './hosting-monitor';
import {endExpiredSnoozes} from './notice-actions';
import {syncWorkspaceNotices} from './notices';
import type {PackageSources} from './package-sources';

/** What the scheduled job gets back: one summary per check. */
export type WorkspaceRefresh = {
  dependencies: DependencyRefreshSummary & {apps: number};
  hosting: HostingRefreshSummary;
};

/** Test seams: fake sources for each check. */
/** `deadline`: [110] the daily job call's; past it no source is asked, and what was not checked keeps what it had. */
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
    hostingTime === 0
      ? {apps: 0, hosting: 0, failedSources: []}
      : await refreshWorkspaceHostingHealth(db, workspaceId, {...options.hosting, scoreCause: null, budgetMs: hostingTime});
  // Every active app's notices follow what both checks stored (also ages end-of-support dates daily), then its score is recorded.
  await syncWorkspaceNotices(db, workspaceId, options.hosting?.now);
  // Snoozes whose date has come go back to new, with an audit event each.
  await endExpiredSnoozes(db, workspaceId, options.hosting?.now);
  return {dependencies, hosting};
}
