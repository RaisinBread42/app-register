import {ENTITY_ACTION, ENV, RESOURCE_KIND} from '@/lib/constants';
import {created, entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {createEmailPort} from '@/lib/email';
import {getIncident, listIncidents, recordIncident, sendIncidentAlert, type IncidentWrite} from '@/lib/services/cima-incidents';

type Context = {params: Promise<{id: string}>};

/** GET /api/cima/entities/:id/incidents → `{ incidents }` ([100]): the entity's incidents, most urgent on the notification clock first. */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId}) => ok({incidents: await listIncidents(db, workspaceId, id)}), {entity: {id, action: ENTITY_ACTION.read}});
}

/**
 * POST /api/cima/entities/:id/incidents `{ title, discoveredAt, severity?, materiality?, impact?, ownerPersonId?, affected?, checks? }`
 * → 201 `{ incident }` ([100]): records an incident (a compliance owner or contributor). Material or potentially material
 * raises the immediate alert: an audit event, and an email to the compliance owners once it has committed.
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  let write: IncidentWrite | null = null;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) => {
      write = await recordIncident(db, workspaceId, id, jsonObject(body), actor, entityCaller({session, scopes}));
      return created({incident: await getIncident(db, workspaceId, write.id, id)}, {kind: RESOURCE_KIND.cimaIncident, id: write.id});
    },
    {
      entity: {id, action: ENTITY_ACTION.record},
      afterCommit: async ({db, workspaceId, actor: alertActor}) =>
        write?.isAlertRaised && sendIncidentAlert(db, workspaceId, write.id, alertActor, {email: createEmailPort(), from: process.env[ENV.emailFrom] ?? '', appUrl: process.env[ENV.appPublicUrl] || process.env[ENV.appUrl]}),
    },
  );
}
