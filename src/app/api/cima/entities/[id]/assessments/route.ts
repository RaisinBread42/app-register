import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {created, entityCaller, handle, ok} from '@/lib/api/http';
import {getAssessmentRegister, startAssessment} from '@/lib/services/cima-assessments';

type Context = {params: Promise<{id: string}>};

/**
 * GET /api/cima/entities/:id/assessments → `{ register }` ([101]): the assessment schedule and where the entity stands
 * against it, its annual self-assessments with their attestations, and the board's decisions and actions; anyone with a
 * role on the entity.
 */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId}) => ok({register: await getAssessmentRegister(db, workspaceId, id)}), {entity: {id, action: ENTITY_ACTION.read}});
}

/**
 * POST /api/cima/entities/:id/assessments → 201 `{ register }` ([101], T06): the compliance owner or a contributor starts
 * the assessment due next on the approved schedule, against the active pack version. A cycle already started is a 400.
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, actor, session, scopes}) => created({register: await startAssessment(db, workspaceId, id, actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.cimaAssessments, id}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
