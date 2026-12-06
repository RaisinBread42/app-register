import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {created, entityCaller, handle, jsonObject} from '@/lib/api/http';
import {addExitTask} from '@/lib/services/cima-continuity';

/**
 * POST /api/cima/entities/:id/arrangements/:arrangementId/exit-tasks `{ kind?, title?, dueOn? }` → 201 `{ exitTask }`
 * ([104]): the compliance owner or a contributor adds an exit step (or the arrangement's one data return or destruction
 * task). An audit event.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; arrangementId: string}>}): Promise<Response> {
  const {id, arrangementId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) => {
      const exitTask = await addExitTask(db, workspaceId, id, arrangementId, jsonObject(body), actor, entityCaller({session, scopes}));
      return created({exitTask}, {kind: RESOURCE_KIND.exitTask, id: exitTask.id});
    },
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
