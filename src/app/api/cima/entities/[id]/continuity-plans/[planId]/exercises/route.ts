import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {created, entityCaller, handle, jsonObject} from '@/lib/api/http';
import {scheduleExercise} from '@/lib/services/cima-continuity';

/**
 * POST /api/cima/entities/:id/continuity-plans/:planId/exercises `{ title, assetId, scheduledOn }` → 201 `{ exercise }`
 * ([104]): the compliance owner or a contributor schedules a recovery exercise of one app the plan covers. An audit event.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; planId: string}>}): Promise<Response> {
  const {id, planId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) => {
      const exercise = await scheduleExercise(db, workspaceId, id, planId, jsonObject(body), actor, entityCaller({session, scopes}));
      return created({exercise}, {kind: RESOURCE_KIND.recoveryExercise, id: exercise.id});
    },
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
