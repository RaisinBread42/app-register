import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {updateRiskPolicy} from '@/lib/services/cima-risks';

/**
 * PATCH /api/cima/entities/:id/risk-policy `{ tolerance?, toleranceApprovedOn?, toleranceApproval?, reviewMonths?, highRiskReviewMonths? }`
 * → `{ policy }` ([99]): the compliance owner or a tenant admin, signed in themselves, records the tolerance the governing
 * body approved and the reassessment policy; only the fields sent change, each kept in the history.
 */
export async function PATCH(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) => ok({policy: await updateRiskPolicy(db, workspaceId, id, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.cimaRiskPolicy, id}),
    {entity: {id, action: ENTITY_ACTION.manage}},
  );
}
