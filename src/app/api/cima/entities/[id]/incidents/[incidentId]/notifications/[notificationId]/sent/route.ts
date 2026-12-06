import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {recordNotificationSent, getIncident} from '@/lib/services/cima-incidents';

type Context = {params: Promise<{id: string; incidentId: string; notificationId: string}>};

/** POST …/notifications/:notificationId/sent `{ sentAt, method }` → `{ incident }` ([100]): records that a person sent the approved notification outside App Register. */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id, incidentId, notificationId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) => {
      const write = await recordNotificationSent(db, workspaceId, id, incidentId, notificationId, jsonObject(body), actor, entityCaller({session, scopes}));
      return ok({incident: await getIncident(db, workspaceId, write.id, id)}, {kind: RESOURCE_KIND.cimaIncident, id: write.id});
    },
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
