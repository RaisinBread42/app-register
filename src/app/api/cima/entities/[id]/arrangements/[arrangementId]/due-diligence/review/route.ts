import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, ok} from '@/lib/api/http';
import {reviewDueDiligence} from '@/lib/services/cima-due-diligence';

/**
 * POST /api/cima/entities/:id/arrangements/:arrangementId/due-diligence/review → `{ arrangement }` ([99]): a person signed
 * in themselves who may approve marks the due diligence reviewed, once every area is recorded; the next review follows
 * the entity's policy. A repeat is a 400.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; arrangementId: string}>}): Promise<Response> {
  const {id, arrangementId} = await params;
  return handle(
    request,
    async ({db, workspaceId, actor, session, scopes}) =>
      ok({arrangement: await reviewDueDiligence(db, workspaceId, id, arrangementId, actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.cimaArrangement, id: arrangementId}),
    {entity: {id, action: ENTITY_ACTION.approve}},
  );
}
