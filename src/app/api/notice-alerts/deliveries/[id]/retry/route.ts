import {handle, ok} from '@/lib/api/http';
import {listDeliveries, retryDelivery} from '@/lib/services/notice-alert-send';

type Context = {params: Promise<{id: string}>};

/**
 * POST /api/notice-alerts/deliveries/:id/retry → `{ deliveries }` ([35]): puts a failed or interrupted
 * delivery back in the queue for the next send. Repeating it is harmless (it is already queued).
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, actor}) => {
      await retryDelivery(db, workspaceId, id, actor);
      return ok({deliveries: await listDeliveries(db, workspaceId)});
    },
    {isSafeToRepeat: true, isAdminOnly: true},
  );
}
