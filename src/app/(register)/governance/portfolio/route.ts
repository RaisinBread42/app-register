import {API_HEADER, CSV_CONTENT_TYPE, HTTP_STATUS, NO_STORE} from '@/lib/constants';
import {todayIso} from '@/lib/notice-alerts';
import {ApiError, apiClient} from '@/lib/ui/api-client';

/**
 * GET /governance/portfolio ([45]): the portfolio report as a CSV file, read through the API as the signed-in user.
 * A refusal (demo data loaded) is said as such, as the PDF report does.
 */
export async function GET(): Promise<Response> {
  let csv: string;
  try {
    csv = await apiClient().exportPortfolio();
  } catch (error) {
    if (error instanceof ApiError && error.status === HTTP_STATUS.badRequest) {
      return new Response(error.message, {status: HTTP_STATUS.badRequest});
    }
    throw error;
  }
  return new Response(csv, {
    headers: {
      [API_HEADER.contentType]: CSV_CONTENT_TYPE,
      [API_HEADER.contentDisposition]: `attachment; filename="portfolio-${todayIso()}.csv"`,
      [API_HEADER.cacheControl]: NO_STORE,
    },
  });
}
