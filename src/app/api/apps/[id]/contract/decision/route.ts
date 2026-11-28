import {API_KEY_SCOPE, RESOURCE_KIND, SCORE_CAUSE} from '@/lib/constants';
import {handle, jsonObject, ok} from '@/lib/api/http';
import {getApp} from '@/lib/services/apps';
import {recordDecision} from '@/lib/services/contracts';
import {syncAppNoticesSafely} from '@/lib/services/notices';

type Context = {params: Promise<{id: string}>};

/**
 * POST /api/apps/:id/contract/decision `{ decision: renew | cancel | renegotiate, note }` → `{ app: AppDetail }`.
 * Records what happens at the current cancellation deadline; it is then no longer overdue. Writes an audit event.
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      await recordDecision(db, workspaceId, id, jsonObject<{decision?: unknown; note?: unknown}>(body), actor);
      const app = await getApp(db, workspaceId, id);
      return ok({app}, {kind: RESOURCE_KIND.app, id: app.id});
    },
    {requiredScope: API_KEY_SCOPE.appsWrite, afterCommit: ({db, workspaceId}) => syncAppNoticesSafely(db, workspaceId, id, SCORE_CAUSE.contractEdit)},
  );
}
