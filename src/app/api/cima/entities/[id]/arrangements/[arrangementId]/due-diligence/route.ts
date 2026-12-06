import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {recordDueDiligenceCheck} from '@/lib/services/cima-due-diligence';

/**
 * PATCH /api/cima/entities/:id/arrangements/:arrangementId/due-diligence `{ area, result, notes?, checkedOn? }` →
 * `{ arrangement }` ([99]): records what due diligence found for one area; the due diligence is then in progress.
 */
export async function PATCH(request: Request, {params}: {params: Promise<{id: string; arrangementId: string}>}): Promise<Response> {
  const {id, arrangementId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      ok({arrangement: await recordDueDiligenceCheck(db, workspaceId, id, arrangementId, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.cimaArrangement, id: arrangementId}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
