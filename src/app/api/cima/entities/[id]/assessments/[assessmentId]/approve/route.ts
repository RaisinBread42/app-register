import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, ok} from '@/lib/api/http';
import {approveAssessment} from '@/lib/services/cima-assessments';

/**
 * POST /api/cima/entities/:id/assessments/:assessmentId/approve → `{ register }` ([101], T06): the compliance owner or an
 * independent reviewer, signed in, signs off a submitted assessment. Never someone who started or submitted it, nor,
 * where independence is required, someone who attested any of it (403). Approving it again is a 400.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; assessmentId: string}>}): Promise<Response> {
  const {id, assessmentId} = await params;
  return handle(
    request,
    async ({db, workspaceId, actor, session, scopes}) => ok({register: await approveAssessment(db, workspaceId, id, assessmentId, actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.cimaAssessments, id}),
    {entity: {id, action: ENTITY_ACTION.approve}},
  );
}
