import {API_KEY_SCOPE} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {getPlanUsage} from '@/lib/services/plans';

/**
 * GET /api/workspace/plan → `{ plan: { plan, apps, sources } }` ([83]): the workspace's plan and how much of each limit
 * it uses (`limit` null: none). The Applications page reads it to show the upgrade card at the limit.
 */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok({plan: await getPlanUsage(db, workspaceId)}), {requiredScope: API_KEY_SCOPE.appsRead});
}
