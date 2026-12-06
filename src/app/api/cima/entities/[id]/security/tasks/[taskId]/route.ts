import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {updateSecurityTask} from '@/lib/services/cima-security';

/**
 * PATCH /api/cima/entities/:id/security/tasks/:taskId `{ ownerUserId?, cadenceMonths?, evidenceIds? }` → `{ task }` ([103]):
 * the compliance owner or a contributor changes the fields sent. A new policy cadence waits for approval again; a clause
 * cadence can only be made more frequent. An audit event per field changed.
 */
export async function PATCH(request: Request, {params}: {params: Promise<{id: string; taskId: string}>}): Promise<Response> {
  const {id, taskId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      ok({task: await updateSecurityTask(db, workspaceId, id, taskId, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.securityTask, id: taskId}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
