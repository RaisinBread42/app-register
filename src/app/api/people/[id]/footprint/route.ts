import {handle, ok} from '@/lib/api/http';
import {personFootprint} from '@/lib/services/leavers';

/**
 * GET /api/people/:id/footprint → `{ footprint }` ([79]): every active application the person owns or backs up, their
 * active access and their open notices, with the leaver checklist's progress. Names, never emails.
 */
export async function GET(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId}) => ok({footprint: await personFootprint(db, workspaceId, id)}));
}
