import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, ok} from '@/lib/api/http';
import {submitAssessment} from '@/lib/services/cima-assessments';

/**
 * POST /api/cima/entities/:id/assessments/:assessmentId/submit → `{ register }` ([101]): the compliance owner or a
 * contributor, signed in, submits a draft for approval once every control's applicability is decided and every
 * applicable control is attested.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; assessmentId: string}>}): Promise<Response> {
  const {id, assessmentId} = await params;
  return handle(
    request,
    async ({db, workspaceId, actor, session, scopes}) => ok({register: await submitAssessment(db, workspaceId, id, assessmentId, actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.cimaAssessments, id}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
