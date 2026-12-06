import {API_HEADER, CSV_CONTENT_TYPE, HTTP_STATUS, NO_STORE} from '@/lib/constants';
import {todayIso} from '@/lib/notice-alerts';
import {ApiError, apiClient} from '@/lib/ui/api-client';

/**
 * GET /governance/cima/:id/providers/export ([97]): the outsourcing register as a CSV file, read through the API as the
 * signed-in person, so their entity role is checked there. No role on the entity is the same 404 as an unknown one.
 */
export async function GET(_request: Request, {params}: {params: Promise<{entityId: string}>}): Promise<Response> {
  const {entityId} = await params;
  let csv: string;
  try {
    csv = await apiClient().exportProviders(entityId);
  } catch (error) {
    if (error instanceof ApiError && error.status === HTTP_STATUS.notFound) {
      return new Response(error.message, {status: HTTP_STATUS.notFound});
    }
    throw error;
  }
  return new Response(csv, {
    headers: {
      [API_HEADER.contentType]: CSV_CONTENT_TYPE,
      [API_HEADER.contentDisposition]: `attachment; filename="outsourcing-register-${todayIso()}.csv"`,
      [API_HEADER.cacheControl]: NO_STORE,
    },
  });
}
