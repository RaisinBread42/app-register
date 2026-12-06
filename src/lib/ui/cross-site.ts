import {API_HEADER, FETCH_SITE, HTTP_STATUS, NOSNIFF, NO_STORE, TEXT_CONTENT_TYPE} from '@/lib/constants';

const ACCEPTED_SITES = new Set<string>(Object.values(FETCH_SITE));

/**
 * [106] A page download another site asked for (a link, form or image there) is refused with a 403, so no other site can
 * make a signed-in person's browser download a report or an evidence file, use up their rate limit or add to the audit
 * trail. Browsers name where a request came from in Sec-Fetch-Site; a request without it (an older browser, a script) is
 * let through, as the API still checks who asks. Null: the download may go ahead.
 */
export function crossSiteRefusal(request: Request): Response | null {
  const site = request.headers.get(API_HEADER.secFetchSite);
  if (site === null || ACCEPTED_SITES.has(site)) {
    return null;
  }
  return new Response('Open this download from App Register itself, not from another site', {
    status: HTTP_STATUS.forbidden,
    headers: {[API_HEADER.contentType]: TEXT_CONTENT_TYPE, [API_HEADER.contentTypeOptions]: NOSNIFF, [API_HEADER.cacheControl]: NO_STORE},
  });
}
