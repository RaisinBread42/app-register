import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {created, entityCaller, handle, jsonObject} from '@/lib/api/http';
import {createArrangement} from '@/lib/services/cima-providers';

/** POST /api/cima/entities/:id/providers/:providerId/arrangements `{ service, … }` → 201 `{ arrangement }` ([97]): an outsourcing arrangement; an audit event. */
export async function POST(request: Request, {params}: {params: Promise<{id: string; providerId: string}>}): Promise<Response> {
  const {id, providerId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) => {
      const arrangement = await createArrangement(db, workspaceId, id, providerId, jsonObject(body), actor, entityCaller({session, scopes}));
      return created({arrangement}, {kind: RESOURCE_KIND.cimaArrangement, id: arrangement.id});
    },
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
