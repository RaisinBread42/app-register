import {ENTITY_ACTION} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {listEntityControls} from '@/lib/services/control-packs';

/**
 * GET /api/cima/entities/:id/controls → `{ packs, controls, readiness, available }` ([94]): anyone with a role on the
 * entity. Each control with its source clause and status; readiness counts only the active, in-force controls.
 */
export async function GET(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId}) => ok(await listEntityControls(db, workspaceId, id)), {entity: {id, action: ENTITY_ACTION.read}});
}
