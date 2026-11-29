import {API_HEADER, NO_STORE} from '@/lib/constants';
import {apiClient} from '@/lib/ui/api-client';

/**
 * GET /demo-state ([38]) → `{hasDemoData}`: true, false, or null when the API cannot answer. The Demo banner reads it on
 * each page change with a plain request (a server action would hold up the page's own navigation while it runs).
 */
export async function GET(): Promise<Response> {
  let hasDemoData: boolean | null = null;
  try {
    hasDemoData = (await apiClient().getOnboarding()).demoLoadedAt !== null;
  } catch {
    hasDemoData = null;
  }
  return Response.json({hasDemoData}, {headers: {[API_HEADER.cacheControl]: NO_STORE}});
}
