import {API_HEADER, CIMA_REPORT_KINDS, NOSNIFF, NO_STORE, REPORT_DOWNLOAD_PARAM, REPORT_FLAG_ON, REPORT_FORMAT, REPORT_FORMATS, TEXT_CONTENT_TYPE, type CimaReportKind, type ReportFormat} from '@/lib/constants';
import {ApiError, apiClient} from '@/lib/ui/api-client';
import {crossSiteRefusal} from '@/lib/ui/cross-site';

/** The API's headers that travel with a report: an attachment, never sniffed, cached or run. */
const PASSED_ON = [API_HEADER.contentType, API_HEADER.contentDisposition, API_HEADER.cacheControl, API_HEADER.contentTypeOptions, API_HEADER.contentSecurityPolicy];

const oneOf = <T extends string>(values: readonly T[], value: string | null): T | null => (value !== null && (values as readonly string[]).includes(value) ? (value as T) : null);

/**
 * GET /governance/cima/:entityId/reports/download?format=&kind=&snapshot=&redacted=true ([106] AC4): asks the API, as the
 * signed-in person, for a single-use link to one report or the bundle and passes the file on with the API's headers, so
 * it is always downloaded and never shown in the page. A refusal (no role, a rate limit) is plain text with its status;
 * one another site asked for is refused before any link is made (`crossSiteRefusal`).
 */
export async function GET(request: Request, {params}: {params: Promise<{entityId: string}>}): Promise<Response> {
  const refused = crossSiteRefusal(request);
  if (refused) {
    return refused;
  }
  const {entityId} = await params;
  const query = new URL(request.url).searchParams;
  const format = oneOf<ReportFormat>(REPORT_FORMATS, query.get(REPORT_DOWNLOAD_PARAM.format)) ?? REPORT_FORMAT.zip;
  const kind = format === REPORT_FORMAT.zip ? null : oneOf<CimaReportKind>(CIMA_REPORT_KINDS, query.get(REPORT_DOWNLOAD_PARAM.kind));
  let file: Response;
  try {
    const client = apiClient();
    const link = await client.createReportLink(entityId, {format, kind, snapshotId: query.get(REPORT_DOWNLOAD_PARAM.snapshot), isRedacted: query.get(REPORT_DOWNLOAD_PARAM.redacted) === REPORT_FLAG_ON});
    file = await client.downloadReport(link.url);
  } catch (error) {
    if (error instanceof ApiError) {
      return new Response(error.message, {status: error.status, headers: {[API_HEADER.contentType]: TEXT_CONTENT_TYPE, [API_HEADER.contentTypeOptions]: NOSNIFF, [API_HEADER.cacheControl]: NO_STORE}});
    }
    throw error;
  }
  const headers = new Headers();
  for (const name of PASSED_ON) {
    const value = file.headers.get(name);
    if (value) {
      headers.set(name, value);
    }
  }
  return new Response(await file.arrayBuffer(), {headers});
}
