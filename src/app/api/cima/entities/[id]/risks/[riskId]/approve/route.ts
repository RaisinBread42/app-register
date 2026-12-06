import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, ok} from '@/lib/api/http';
import {approveRisk} from '@/lib/services/cima-risks';

/**
 * POST /api/cima/entities/:id/risks/:riskId/approve → `{ risk }` ([99]): a person signed in themselves (never an API key
 * or an AI agent) who may approve, and did not assess it, approves the risk's complete assessment. A repeat is a 400.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; riskId: string}>}): Promise<Response> {
  const {id, riskId} = await params;
  return handle(
    request,
    async ({db, workspaceId, actor, session, scopes}) => ok({risk: await approveRisk(db, workspaceId, id, riskId, actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.cimaRisk, id: riskId}),
    {entity: {id, action: ENTITY_ACTION.approve}},
  );
}
