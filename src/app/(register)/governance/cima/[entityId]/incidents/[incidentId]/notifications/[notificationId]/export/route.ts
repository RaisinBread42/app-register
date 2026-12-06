import {API_HEADER, NO_STORE, TEXT_CONTENT_TYPE} from '@/lib/constants';
import {apiClient} from '@/lib/ui/api-client';

type Context = {params: Promise<{entityId: string; incidentId: string; notificationId: string}>};

/**
 * GET /governance/cima/:id/incidents/:incidentId/notifications/:notificationId/export ([100]): the notification as a text
 * file, read through the API as the signed-in person (who needs a role on the entity). Downloading it sends nothing and
 * never marks it sent.
 */
export async function GET(_request: Request, {params}: Context): Promise<Response> {
  const {entityId, incidentId, notificationId} = await params;
  const text = await apiClient().exportCimaNotification(entityId, incidentId, notificationId);
  return new Response(text, {
    headers: {
      [API_HEADER.contentType]: TEXT_CONTENT_TYPE,
      [API_HEADER.contentDisposition]: `attachment; filename="cima-notification-${notificationId.slice(0, 8)}.txt"`,
      [API_HEADER.cacheControl]: NO_STORE,
    },
  });
}
