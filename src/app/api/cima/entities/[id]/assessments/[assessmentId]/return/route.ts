import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {returnAssessment} from '@/lib/services/cima-assessments';

/**
 * POST /api/cima/entities/:id/assessments/:assessmentId/return `{ note }` → `{ register }` ([101]): the compliance owner
 * or an independent reviewer, signed in, returns a submitted assessment to draft, saying what needs to change.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; assessmentId: string}>}): Promise<Response> {
  const {id, assessmentId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      ok({register: await returnAssessment(db, workspaceId, id, assessmentId, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.cimaAssessments, id}),
    {entity: {id, action: ENTITY_ACTION.approve}},
  );
}
