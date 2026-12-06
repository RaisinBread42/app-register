import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {updateArrangement} from '@/lib/services/cima-providers';

/** PATCH /api/cima/entities/:id/arrangements/:arrangementId `{ any arrangement field }` → `{ arrangement }` ([97]): only the fields sent change; an audit event naming them. */
export async function PATCH(request: Request, {params}: {params: Promise<{id: string; arrangementId: string}>}): Promise<Response> {
  const {id, arrangementId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      ok({arrangement: await updateArrangement(db, workspaceId, id, arrangementId, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.cimaArrangement, id: arrangementId}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
