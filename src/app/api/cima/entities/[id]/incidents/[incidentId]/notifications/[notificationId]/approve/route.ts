import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, ok} from '@/lib/api/http';
import {approveNotification, getIncident} from '@/lib/services/cima-incidents';

type Context = {params: Promise<{id: string; incidentId: string; notificationId: string}>};

/** POST …/notifications/:notificationId/approve → `{ incident }` ([100]): a person signed in themselves (never an API key or an AI agent) who may approve approves the draft. */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id, incidentId, notificationId} = await params;
  return handle(
    request,
    async ({db, workspaceId, actor, session, scopes}) => {
      const write = await approveNotification(db, workspaceId, id, incidentId, notificationId, actor, entityCaller({session, scopes}));
      return ok({incident: await getIncident(db, workspaceId, write.id, id)}, {kind: RESOURCE_KIND.cimaIncident, id: write.id});
    },
    {entity: {id, action: ENTITY_ACTION.approve}},
  );
}
