import {API_HEADER, EVIDENCE_VERSION_PARAM, NOSNIFF, NO_STORE, TEXT_CONTENT_TYPE} from '@/lib/constants';
import {ApiError, apiClient} from '@/lib/ui/api-client';
import {crossSiteRefusal} from '@/lib/ui/cross-site';

/** The API's headers that travel with an evidence file: an attachment of octet-stream, never sniffed, cached or run. */
const PASSED_ON = [API_HEADER.contentType, API_HEADER.contentDisposition, API_HEADER.cacheControl, API_HEADER.contentTypeOptions, API_HEADER.contentSecurityPolicy];

/** The version asked for, or undefined for the current one: only a whole number counts. */
function versionOf(request: Request): number | undefined {
  const value = new URL(request.url).searchParams.get(EVIDENCE_VERSION_PARAM);
  return value !== null && /^[1-9][0-9]{0,5}$/.test(value) ? Number(value) : undefined;
}

/**
 * GET /governance/cima/:entityId/evidence/:evidenceId/download ([95] AC4): asks the API, as the signed-in person, for a
 * single-use link to the version's file and passes the file on with the API's headers, so it is always downloaded and
 * never shown in the page. A refusal (no role, a file waiting for its scan, a rate limit) is plain text with its status;
 * one another site asked for is refused before any link is made (`crossSiteRefusal`).
 */
export async function GET(request: Request, {params}: {params: Promise<{entityId: string; evidenceId: string}>}): Promise<Response> {
  const refused = crossSiteRefusal(request);
  if (refused) {
    return refused;
  }
  const {entityId, evidenceId} = await params;
  let file: Response;
  try {
    const client = apiClient();
    const link = await client.createEvidenceDownloadLink(entityId, evidenceId, versionOf(request));
    file = await client.downloadEvidence(link.url);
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
