import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {terminateArrangement} from '@/lib/services/cima-providers';

/**
 * POST /api/cima/entities/:id/arrangements/:arrangementId/terminate `{ terminatedOn?, exitEvidence?, dataReturnEvidence? }`
 * → `{ arrangement }` ([97], T03): the arrangement and its history stay; missing exit or data-return evidence shows as a gap.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; arrangementId: string}>}): Promise<Response> {
  const {id, arrangementId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      ok({arrangement: await terminateArrangement(db, workspaceId, id, arrangementId, body ? jsonObject(body) : {}, actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.cimaArrangement, id: arrangementId}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
