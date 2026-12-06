import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, ok} from '@/lib/api/http';
import {approveDueDiligenceException} from '@/lib/services/cima-due-diligence';

/**
 * POST /api/cima/entities/:id/arrangements/:arrangementId/exceptions/:exceptionId/approve → `{ arrangement }` ([99]): a
 * person signed in themselves who may approve, and did not ask for it, approves the exception. A repeat is a 400.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; arrangementId: string; exceptionId: string}>}): Promise<Response> {
  const {id, arrangementId, exceptionId} = await params;
  return handle(
    request,
    async ({db, workspaceId, actor, session, scopes}) =>
      ok({arrangement: await approveDueDiligenceException(db, workspaceId, id, arrangementId, exceptionId, actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.cimaArrangement, id: arrangementId}),
    {entity: {id, action: ENTITY_ACTION.approve}},
  );
}
