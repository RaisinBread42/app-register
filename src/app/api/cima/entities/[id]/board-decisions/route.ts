import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {created, entityCaller, handle, jsonObject} from '@/lib/api/http';
import {recordBoardDecision} from '@/lib/services/cima-assessments';

/**
 * POST /api/cima/entities/:id/board-decisions `{ decidedOn, title, details?, assessmentId? }` → 201 `{ register }` ([101]):
 * the compliance owner or a contributor, signed in, records a decision of the governing body. Never changed afterwards.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      created({register: await recordBoardDecision(db, workspaceId, id, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.cimaAssessments, id}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
