import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, ok} from '@/lib/api/http';
import {approveSecurityCadence} from '@/lib/services/cima-security';

/**
 * POST /api/cima/entities/:id/security/tasks/:taskId/approve → `{ task }` ([103], AC1): the compliance owner or an
 * independent reviewer, signed in, approves the task's policy cadence; never the person who set it (403). An audit event.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; taskId: string}>}): Promise<Response> {
  const {id, taskId} = await params;
  return handle(
    request,
    async ({db, workspaceId, actor, session, scopes}) => ok({task: await approveSecurityCadence(db, workspaceId, id, taskId, actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.securityTask, id: taskId}),
    {entity: {id, action: ENTITY_ACTION.approve}},
  );
}
