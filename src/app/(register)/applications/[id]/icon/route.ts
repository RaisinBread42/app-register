import {API_HEADER, HTTP_STATUS} from '@/lib/constants';
import {ApiError, apiClient} from '@/lib/ui/api-client';

/** The API's headers that travel with an icon: its type, caching, no sniffing, and an SVG's content rules. */
const PASSED_ON = [API_HEADER.contentType, API_HEADER.cacheControl, API_HEADER.contentTypeOptions, API_HEADER.contentSecurityPolicy];

/**
 * GET /applications/:id/icon ([80]): the app's stored icon for the page's <img>, read through the API as the signed-in
 * user (so only from their workspace), with the API's headers. 404 when there is none.
 */
export async function GET(_request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  let icon: Response;
  try {
    icon = await apiClient().getAppIcon(id);
  } catch (error) {
    if (error instanceof ApiError && error.status === HTTP_STATUS.notFound) {
      return new Response(null, {status: HTTP_STATUS.notFound});
    }
    throw error;
  }
  const headers = new Headers();
  for (const name of PASSED_ON) {
    const value = icon.headers.get(name);
    if (value) {
      headers.set(name, value);
    }
  }
  return new Response(await icon.arrayBuffer(), {headers});
}
