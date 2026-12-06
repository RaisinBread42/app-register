import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {created, entityCaller, handle, jsonObject} from '@/lib/api/http';
import {addBoardAction} from '@/lib/services/cima-assessments';

/**
 * POST /api/cima/entities/:id/board-decisions/:decisionId/actions `{ title, ownerUserId?, dueOn? }` → 201 `{ register }`
 * ([101]): the compliance owner or a contributor adds a follow-up action to a board decision. It is open until verified.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; decisionId: string}>}): Promise<Response> {
  const {id, decisionId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      created({register: await addBoardAction(db, workspaceId, id, decisionId, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.cimaAssessments, id}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
