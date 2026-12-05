import type {Metadata} from 'next';
import {headers} from 'next/headers';
import {API_HEADER, HTTP_STATUS, PRODUCT_NAME} from '@/lib/constants';
import {visitorAddress} from '@/lib/rate-limit';
import {ApiError, publicApiClient} from '@/lib/ui/api-client';
import {ShareUnavailable, ShareView} from './ShareView';

/** [90] Rendered on every request and never cached (Next sends `no-store` for a dynamic page). */
export const dynamic = 'force-dynamic';

/** [90] Never indexed, and the token in the address is never sent on as a referrer. */
export const metadata: Metadata = {
  title: `Read-only report · ${PRODUCT_NAME}`,
  robots: {index: false, follow: false},
  referrer: 'no-referrer',
};

/**
 * [90] The public, read-only summary a share link opens, signed out. It asks the API with no token at all: the share
 * token is the only key, and the API works the summary out from the workspace and answers only what the page shows.
 * The visitor's address is passed on for the rate limit.
 */
export default async function SharePage({params}: {params: Promise<{token: string}>}) {
  const {token} = await params;
  const visitor = visitorAddress((await headers()).get(API_HEADER.forwardedFor));
  const summary = await publicApiClient()
    .sharedSummary(token, visitor)
    .catch((error: unknown) => {
      if (error instanceof ApiError && (error.status === HTTP_STATUS.notFound || error.status === HTTP_STATUS.tooManyRequests)) {
        return error;
      }
      throw error;
    });
  if (summary instanceof ApiError) {
    return <ShareUnavailable isRateLimited={summary.status === HTTP_STATUS.tooManyRequests} />;
  }
  return <ShareView summary={summary} />;
}
