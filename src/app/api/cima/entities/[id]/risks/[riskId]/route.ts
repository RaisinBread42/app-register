import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {getRisk, updateRisk} from '@/lib/services/cima-risks';

type Context = {params: Promise<{id: string; riskId: string}>};

/** GET /api/cima/entities/:id/risks/:riskId → `{ risk }` ([99]): one risk with its history, from what to what. */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id, riskId} = await params;
  return handle(request, async ({db, workspaceId}) => ok({risk: await getRisk(db, workspaceId, riskId, id)}), {entity: {id, action: ENTITY_ACTION.read}});
}

/** PATCH /api/cima/entities/:id/risks/:riskId `{ any risk field }` → `{ risk }` ([99]): only the fields sent change; changing the assessment clears its approval. */
export async function PATCH(request: Request, {params}: Context): Promise<Response> {
  const {id, riskId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) => ok({risk: await updateRisk(db, workspaceId, id, riskId, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.cimaRisk, id: riskId}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
