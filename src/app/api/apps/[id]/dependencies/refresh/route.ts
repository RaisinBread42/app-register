import {handle, ok} from '@/lib/api/http';
import {checkNow} from '@/lib/services/check-now';

type Context = {params: Promise<{id: string}>};

/**
 * POST /api/apps/:id/dependencies/refresh → `{ refresh, read, changes, resolved, stillOpen, storedVersions }`
 * [131] Check now: reads the linked repository's package file, then checks the app's dependencies against the npm
 * registry and OSV, and answers what was read, what changed, what it resolved and what is still open. Safe to repeat.
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId, actor}) => ok(await checkNow(db, workspaceId, id, actor)), {isSafeToRepeat: true});
}
