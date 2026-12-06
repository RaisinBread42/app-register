import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {getContinuityPlan, updateContinuityPlan} from '@/lib/services/cima-continuity';

type Context = {params: Promise<{id: string; planId: string}>};

/** GET /api/cima/entities/:id/continuity-plans/:planId → `{ plan }` ([104]): with its apps, providers, exercises and gaps. */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id, planId} = await params;
  return handle(request, async ({db, workspaceId}) => ok({plan: await getContinuityPlan(db, workspaceId, id, planId)}), {entity: {id, action: ENTITY_ACTION.read}});
}

/**
 * PATCH /api/cima/entities/:id/continuity-plans/:planId `{ title?, scope?, ownerUserId?, planEvidenceId?, backups?,
 * backupEvidenceId?, assetIds?, providerIds? }` → `{ plan }` ([104]): only the fields sent change; an audit event per field.
 */
export async function PATCH(request: Request, {params}: Context): Promise<Response> {
  const {id, planId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      ok({plan: await updateContinuityPlan(db, workspaceId, id, planId, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.continuityPlan, id: planId}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
