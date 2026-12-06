import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {updateAssessment, type AssessmentInput} from '@/lib/services/cima-assessments';

/**
 * PATCH /api/cima/entities/:id/assessments/:assessmentId `{ riskAppetite?, documents?, personnel? }` → `{ register }`
 * ([101], AC1): the compliance owner or a contributor changes the fields sent of a draft. An audit event per field changed.
 */
export async function PATCH(request: Request, {params}: {params: Promise<{id: string; assessmentId: string}>}): Promise<Response> {
  const {id, assessmentId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      ok({register: await updateAssessment(db, workspaceId, id, assessmentId, jsonObject<AssessmentInput>(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.cimaAssessments, id}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
