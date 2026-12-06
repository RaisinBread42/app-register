import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {created, entityCaller, handle} from '@/lib/api/http';
import {setUpSecurityTasks} from '@/lib/services/cima-security';

/**
 * POST /api/cima/entities/:id/security/tasks → 201 `{ tasks }` ([103]): the compliance owner or a contributor sets up one
 * evidence task for each area that has none; a clause cadence where a verified clause sets one, else a policy cadence
 * waiting for approval. Nothing left to set up is a 400. An audit event.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, actor, session, scopes}) => created({tasks: await setUpSecurityTasks(db, workspaceId, id, actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.securityTasks, id}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
