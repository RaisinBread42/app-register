import {ENTITY_ACTION, ENV, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {createEmailPort} from '@/lib/email';
import {getIncident, sendIncidentAlert, updateIncident, type IncidentWrite} from '@/lib/services/cima-incidents';

type Context = {params: Promise<{id: string; incidentId: string}>};

/** GET /api/cima/entities/:id/incidents/:incidentId → `{ incident }` ([100]): the incident with its chronology, corrections and notifications. */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id, incidentId} = await params;
  return handle(request, async ({db, workspaceId}) => ok({incident: await getIncident(db, workspaceId, incidentId, id)}), {entity: {id, action: ENTITY_ACTION.read}});
}

/**
 * PATCH /api/cima/entities/:id/incidents/:incidentId `{ title?, severity?, materiality?, impact?, ownerPersonId?, response?,
 * recovery?, findings?, affected?, checks? }` → `{ incident }` ([100]): only the fields sent change; an audit event naming
 * them. A new classification never moves the clock; the discovery time is corrected through `/corrections` instead.
 */
export async function PATCH(request: Request, {params}: Context): Promise<Response> {
  const {id, incidentId} = await params;
  let write: IncidentWrite | null = null;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) => {
      write = await updateIncident(db, workspaceId, id, incidentId, jsonObject(body), actor, entityCaller({session, scopes}));
      return ok({incident: await getIncident(db, workspaceId, write.id, id)}, {kind: RESOURCE_KIND.cimaIncident, id: write.id});
    },
    {
      entity: {id, action: ENTITY_ACTION.record},
      afterCommit: async ({db, workspaceId, actor: alertActor}) =>
        write?.isAlertRaised && sendIncidentAlert(db, workspaceId, write.id, alertActor, {email: createEmailPort(), from: process.env[ENV.emailFrom] ?? '', appUrl: process.env[ENV.appPublicUrl] || process.env[ENV.appUrl]}),
    },
  );
}
