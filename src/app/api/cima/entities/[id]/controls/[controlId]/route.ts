import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {updateEntityControl} from '@/lib/services/control-packs';

type Context = {params: Promise<{id: string; controlId: string}>};

/**
 * PATCH /api/cima/entities/:id/controls/:controlId `{ applicability?, rationale?, ownerUserId? }` → `{ control }` ([94]):
 * the compliance owner or a contributor records whether the control applies (not applicable needs a rationale) and who
 * owns it. An audit event naming the fields.
 */
export async function PATCH(request: Request, {params}: Context): Promise<Response> {
  const {id, controlId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      ok({control: await updateEntityControl(db, workspaceId, id, controlId, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.entityControl, id: controlId}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
