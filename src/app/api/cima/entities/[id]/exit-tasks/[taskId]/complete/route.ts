import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {completeExitTask} from '@/lib/services/cima-continuity';

/**
 * POST /api/cima/entities/:id/exit-tasks/:taskId/complete `{ doneOn, disposalMethod?, evidenceId? }` → `{ exitTask }`
 * ([104], T08): a person signed in records an exit task done; data return or destruction needs its method and evidence.
 * Completing it again is a 400. An audit event.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; taskId: string}>}): Promise<Response> {
  const {id, taskId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      ok({exitTask: await completeExitTask(db, workspaceId, id, taskId, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.exitTask, id: taskId}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
