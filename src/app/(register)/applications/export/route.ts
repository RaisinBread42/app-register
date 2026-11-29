import {API_HEADER, CSV_CONTENT_TYPE, NO_STORE} from '@/lib/constants';
import {todayIso} from '@/lib/notice-alerts';
import {apiClient} from '@/lib/ui/api-client';

/** GET /applications/export ([39]): the active applications as a CSV file, read through the API as the signed-in user. */
export async function GET(): Promise<Response> {
  const csv = await apiClient().exportApps();
  return new Response(csv, {
    headers: {
      [API_HEADER.contentType]: CSV_CONTENT_TYPE,
      [API_HEADER.contentDisposition]: `attachment; filename="applications-${todayIso()}.csv"`,
      [API_HEADER.cacheControl]: NO_STORE,
    },
  });
}
