import {entityReader, handle, ok} from '@/lib/api/http';
import {personFootprint} from '@/lib/services/leavers';

/**
 * GET /api/people/:id/footprint → `{ footprint }` ([79]): every active application the person owns or backs up, their
 * active access, their open notices, [97] the open CIMA arrangements they own on entities the caller may read, with the leaver checklist's progress. Names, never emails.
 */
export async function GET(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId, session, scopes}) => ok({footprint: await personFootprint(db, workspaceId, id, entityReader({session, scopes}))}));
}
