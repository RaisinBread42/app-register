import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {completeBoardAction} from '@/lib/services/cima-assessments';

/**
 * POST /api/cima/entities/:id/board-actions/:actionId/complete `{ note? }` → `{ register }` ([101], T06): the compliance
 * owner or a contributor, signed in, marks an open board action done. It stays open until someone else verifies it.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; actionId: string}>}): Promise<Response> {
  const {id, actionId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      ok({register: await completeBoardAction(db, workspaceId, id, actionId, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.cimaAssessments, id}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
