import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {updatePlanProvider} from '@/lib/services/cima-continuity';

/**
 * PATCH /api/cima/entities/:id/continuity-plans/:planId/providers/:providerId `{ alternative?, recoveryEvidenceId?,
 * exitPlanEvidenceId? }` → `{ plan }` ([104]): what the plan records about one of its providers; only the fields sent change.
 */
export async function PATCH(request: Request, {params}: {params: Promise<{id: string; planId: string; providerId: string}>}): Promise<Response> {
  const {id, planId, providerId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      ok({plan: await updatePlanProvider(db, workspaceId, id, planId, providerId, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.continuityPlan, id: planId}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
