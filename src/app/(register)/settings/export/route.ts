import {API_HEADER, NO_STORE, ZIP_CONTENT_TYPE} from '@/lib/constants';
import {todayIso} from '@/lib/notice-alerts';
import {apiClient} from '@/lib/ui/api-client';

/** GET /settings/export ([41]): every record of the workspace as a ZIP of CSV files, read through the API as the signed-in Admin. */
export async function GET(): Promise<Response> {
  const bytes = await apiClient().exportWorkspace();
  return new Response(bytes, {
    headers: {
      [API_HEADER.contentType]: ZIP_CONTENT_TYPE,
      [API_HEADER.contentDisposition]: `attachment; filename="app-register-export-${todayIso()}.zip"`,
      [API_HEADER.cacheControl]: NO_STORE,
    },
  });
}
