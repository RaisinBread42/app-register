import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {correctDiscovery, getIncident} from '@/lib/services/cima-incidents';

type Context = {params: Promise<{id: string; incidentId: string}>};

/** POST /api/cima/entities/:id/incidents/:incidentId/corrections `{ discoveredAt, reason }` → `{ incident }` ([100]): appends a correction to the discovery time with who and why; the original stays, and the clock runs from the earlier of the two. */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id, incidentId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) => {
      const write = await correctDiscovery(db, workspaceId, id, incidentId, jsonObject(body), actor, entityCaller({session, scopes}));
      return ok({incident: await getIncident(db, workspaceId, write.id, id)}, {kind: RESOURCE_KIND.cimaIncident, id: write.id});
    },
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
