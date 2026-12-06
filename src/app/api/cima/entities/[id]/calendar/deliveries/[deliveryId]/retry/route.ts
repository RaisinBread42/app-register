import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, ok} from '@/lib/api/http';
import {retryCalendarDelivery} from '@/lib/services/cima-calendar';

/**
 * POST /api/cima/entities/:id/calendar/deliveries/:deliveryId/retry → `{ delivery }` ([102], T11): puts a failed or
 * interrupted reminder back in the queue for the next daily run. Anything else is a 400. The compliance owner or a
 * tenant admin; an audit event.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; deliveryId: string}>}): Promise<Response> {
  const {id, deliveryId} = await params;
  return handle(
    request,
    async ({db, workspaceId, actor, session, scopes}) =>
      ok({delivery: await retryCalendarDelivery(db, workspaceId, id, deliveryId, actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.calendarDelivery, id: deliveryId}),
    {entity: {id, action: ENTITY_ACTION.manage}},
  );
}
