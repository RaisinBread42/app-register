import {handle, jsonObject, ok} from '@/lib/api/http';
import {linkCandidate} from '@/lib/services/discovery';

type Context = {params: Promise<{id: string}>};

/**
 * POST /api/discovery/candidates/:id/link `{ appId }` → `{ appId }` ([84], Admin only): "Link to ‹App›". Links a found
 * repository or Azure group to the active application of its name already in the register, and takes it off the review.
 * 409 when that app is no longer of its name (renamed meanwhile), or a repository's app holds another repository; 404 for
 * a candidate of another workspace. Safe to repeat.
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId, body, actor}) => ok(await linkCandidate(db, workspaceId, id, jsonObject(body), actor)), {isAdminOnly: true, isSafeToRepeat: true});
}
