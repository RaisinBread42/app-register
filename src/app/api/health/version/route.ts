import {appVersion} from '@/lib/app-version';
import {API_HEADER, NO_STORE} from '@/lib/constants';

/** Never prerendered at build time or cached: each answer is the running server's version. */
export const dynamic = 'force-dynamic';

/**
 * GET /api/health/version → `{version}` ([149], no token needed): the running build's id, which Next already sends to
 * every visitor with each page. An open page asks for it and offers a reload once it differs from its own. It reads
 * nothing from the request. Never cached.
 */
export function GET(): Response {
  return Response.json({version: appVersion()}, {headers: {[API_HEADER.cacheControl]: NO_STORE}});
}
