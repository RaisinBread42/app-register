import {ENTITY_ACTION, TEXT_CONTENT_TYPE} from '@/lib/constants';
import {handle, text} from '@/lib/api/http';
import {exportNotification} from '@/lib/services/cima-incidents';

type Context = {params: Promise<{id: string; incidentId: string; notificationId: string}>};

/**
 * GET /api/cima/entities/:id/incidents/:incidentId/notifications/:notificationId/export → the notification as plain text
 * ([100]), headed with whether it is a draft. An audit event; it never marks the notification sent.
 */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id, incidentId, notificationId} = await params;
  return handle(request, async ({db, workspaceId, actor}) => text(await exportNotification(db, workspaceId, id, incidentId, notificationId, actor), TEXT_CONTENT_TYPE), {
    entity: {id, action: ENTITY_ACTION.read},
  });
}
