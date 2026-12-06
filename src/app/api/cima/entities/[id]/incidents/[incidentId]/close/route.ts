import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, ok} from '@/lib/api/http';
import {closeIncident, getIncident} from '@/lib/services/cima-incidents';

type Context = {params: Promise<{id: string; incidentId: string}>};

/** POST /api/cima/entities/:id/incidents/:incidentId/close → `{ incident }` ([100]): a compliance owner or independent reviewer closes it; a 400 while a recovery check is unresolved. */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id, incidentId} = await params;
  return handle(
    request,
    async ({db, workspaceId, actor, session, scopes}) => {
      const write = await closeIncident(db, workspaceId, id, incidentId, actor, entityCaller({session, scopes}));
      return ok({incident: await getIncident(db, workspaceId, write.id, id)}, {kind: RESOURCE_KIND.cimaIncident, id: write.id});
    },
    {entity: {id, action: ENTITY_ACTION.approve}},
  );
}
