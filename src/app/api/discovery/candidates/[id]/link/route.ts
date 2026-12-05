import {handle, jsonObject, ok} from '@/lib/api/http';
import {afterAdding, linkCandidate} from '@/lib/services/discovery';

type Context = {params: Promise<{id: string}>};

/**
 * POST /api/discovery/candidates/:id/link `{ appId }` → `{ appId }` ([84], Admin only): "Link to ‹App›". Links a found
 * repository or Azure group to the active application of its name already in the register, and takes it off the review.
 * 404 for a candidate, or an application, of another workspace, or an archived application; 409 when that app is no
 * longer of its name (renamed meanwhile), or a repository's app holds another repository. Safe to repeat. Then, as a
 * single accept does, the app's repository is read and it is scored.
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  let appId: string | null = null;
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      const linked = await linkCandidate(db, workspaceId, id, jsonObject(body), actor);
      appId = linked.appId;
      return ok(linked);
    },
    {isAdminOnly: true, isSafeToRepeat: true, afterCommit: ({db, workspaceId}) => afterAdding(db, workspaceId, appId ? [appId] : [])},
  );
}
