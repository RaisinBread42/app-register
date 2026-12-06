import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {created, entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {continuityRegister, createContinuityPlan} from '@/lib/services/cima-continuity';

type Context = {params: Promise<{id: string}>};

/**
 * GET /api/cima/entities/:id/continuity-plans → `{ plans, exitTasks, uncoveredApps, uncoveredProviders }` ([104]): the
 * entity's continuity plans with their apps, providers, exercises and gaps, every exit task of its arrangements, and the
 * critical apps and material providers no plan covers. Anyone with a role on the entity, or a tenant admin.
 */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId}) => ok(await continuityRegister(db, workspaceId, id)), {entity: {id, action: ENTITY_ACTION.read}});
}

/**
 * POST /api/cima/entities/:id/continuity-plans `{ title, scope?, ownerUserId?, planEvidenceId?, backups?, backupEvidenceId?,
 * assetIds?, providerIds? }` → 201 `{ plan }` ([104]): the compliance owner or a contributor adds a plan. An audit event.
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) => {
      const plan = await createContinuityPlan(db, workspaceId, id, jsonObject(body), actor, entityCaller({session, scopes}));
      return created({plan}, {kind: RESOURCE_KIND.continuityPlan, id: plan.id});
    },
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
