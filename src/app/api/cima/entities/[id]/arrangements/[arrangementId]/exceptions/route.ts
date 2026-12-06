import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {created, entityCaller, handle, jsonObject} from '@/lib/api/http';
import {requestDueDiligenceException} from '@/lib/services/cima-due-diligence';

/**
 * POST /api/cima/entities/:id/arrangements/:arrangementId/exceptions `{ reason, expiresOn }` → 201 `{ arrangement }`
 * ([99]): a person signed in themselves asks for an exception to the due diligence review. It covers nothing until
 * another person approves it, and never erases the gap.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; arrangementId: string}>}): Promise<Response> {
  const {id, arrangementId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      created({arrangement: await requestDueDiligenceException(db, workspaceId, id, arrangementId, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.cimaArrangement, id: arrangementId}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
