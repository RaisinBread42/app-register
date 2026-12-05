import {handle, ok} from '@/lib/api/http';
import {listWorkspaceIdsByHealthStaleness, refreshWorkspaceHealth} from '@/lib/services/monitoring';

/**
 * POST /api/monitoring/refresh → `{ refresh: { dependencies, hosting } }`
 * Runs both workspace checks: every active app's dependencies, then its hosting.
 * The daily scheduled job calls this one endpoint. Safe to repeat.
 * [110] The job's operator credential runs it for every workspace: `{ workspaces: [{ workspaceId, isOk, answer }] }`.
 * No package or hosting source is asked after the call's deadline: what was not checked keeps what it had, and the
 * answer says so (`dependencies.notRead` apps, `hosting.notRead` rows, or `hosting: "notRead"` when it never ran). The
 * operator's run then reads that workspace as NotReached, and takes the workspaces least recently checked first.
 */
export function POST(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, deadline}) => ok({refresh: await refreshWorkspaceHealth(db, workspaceId, {deadline})}),
    {isSafeToRepeat: true, isAdminOnly: true, isDailyJob: true, workspaceOrder: listWorkspaceIdsByHealthStaleness},
  );
}
