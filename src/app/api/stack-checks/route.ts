import {API_HEADER, STACK_CHECK_INPUT_MAX_BYTES, STACK_CHECK_UNKNOWN_ADDRESS} from '@/lib/constants';
import {created, handlePublic} from '@/lib/api/http';
import {visitorAddress} from '@/lib/rate-limit';
import {runPublicStackCheck} from '@/lib/services/stack-checks';

/**
 * POST /api/stack-checks → 201 `{ token, check: StackCheck }` ([91]). No token needed. The body is a package.json as
 * it is on disk, or the address of a public GitHub repository (read through the GitHub API), at most
 * STACK_CHECK_INPUT_MAX_BYTES. Rate-limited per visitor and in all per day (429); 503 when a public source does not answer.
 */
export function POST(request: Request): Promise<Response> {
  return handlePublic(
    request,
    async ({db, body}) => created(await runPublicStackCheck(db, body, visitorAddress(request.headers.get(API_HEADER.forwardedFor)) ?? STACK_CHECK_UNKNOWN_ADDRESS)),
    STACK_CHECK_INPUT_MAX_BYTES,
  );
}
