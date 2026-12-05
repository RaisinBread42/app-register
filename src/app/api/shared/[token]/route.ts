import {API_HEADER, NO_STORE, SHARE_VIEW_RATE_LIMIT, SHARE_VIEW_RATE_WINDOW_MS} from '@/lib/constants';
import {handlePublic, ok} from '@/lib/api/http';
import {createRateLimiter, visitorAddress} from '@/lib/rate-limit';
import {NotFoundError, RateLimitedError} from '@/lib/services/errors';
import {SHARE_LINK_UNAVAILABLE, sharedSummary} from '@/lib/services/share-links';

const UNKNOWN_VISITOR = 'unknown';
const allowVisit = createRateLimiter(SHARE_VIEW_RATE_LIMIT, SHARE_VIEW_RATE_WINDOW_MS);

/**
 * GET /api/shared/:token → `{ summary }` ([90], no sign-in): the read-only workspace summary a share link opens. An
 * expired, revoked or unknown token is the same 404. At most SHARE_VIEW_RATE_LIMIT requests a minute per visitor address,
 * the last X-Forwarded-For entry (the one the ingress appends). Never cached.
 */
export async function GET(request: Request, {params}: {params: Promise<{token: string}>}): Promise<Response> {
  const {token} = await params;
  return handlePublic(request, async ({db}) => {
    const visitor = visitorAddress(request.headers.get(API_HEADER.forwardedFor)) ?? UNKNOWN_VISITOR;
    const visit = allowVisit(visitor);
    if (!visit.isAllowed) {
      throw new RateLimitedError('Too many requests: try again in a minute', visit.retryAfterSeconds);
    }
    const summary = await sharedSummary(db, token);
    if (!summary) {
      throw new NotFoundError(SHARE_LINK_UNAVAILABLE);
    }
    // Never kept by a browser or a proxy: the summary is live and the address holds the token.
    return {...ok({summary}), headers: {[API_HEADER.cacheControl]: NO_STORE}};
  });
}
