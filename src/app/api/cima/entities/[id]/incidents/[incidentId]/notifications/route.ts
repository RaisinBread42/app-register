import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {draftNotification, getIncident} from '@/lib/services/cima-incidents';

type Context = {params: Promise<{id: string; incidentId: string}>};

/** POST /api/cima/entities/:id/incidents/:incidentId/notifications `{ kind? }` → `{ incident }` ([100]): drafts a notification (or a follow-up) from the record. Nothing is sent. */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id, incidentId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) => {
      const write = await draftNotification(db, workspaceId, id, incidentId, jsonObject(body), actor, entityCaller({session, scopes}));
      return ok({incident: await getIncident(db, workspaceId, write.id, id)}, {kind: RESOURCE_KIND.cimaIncident, id: write.id});
    },
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
