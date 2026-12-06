import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, ok} from '@/lib/api/http';
import {approveEntityControl} from '@/lib/services/control-packs';

/**
 * POST /api/cima/entities/:id/controls/:controlId/approve → `{ control }` ([94]): the compliance owner or an independent
 * reviewer, signed in, approves the rationale of a control marked not applicable; never its own author. An audit event.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; controlId: string}>}): Promise<Response> {
  const {id, controlId} = await params;
  return handle(
    request,
    async ({db, workspaceId, actor, session, scopes}) =>
      ok({control: await approveEntityControl(db, workspaceId, id, controlId, actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.entityControl, id: controlId}),
    {entity: {id, action: ENTITY_ACTION.approve}},
  );
}
