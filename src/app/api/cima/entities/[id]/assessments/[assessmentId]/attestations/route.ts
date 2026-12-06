import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {attestControl} from '@/lib/services/cima-assessments';

/**
 * POST /api/cima/entities/:id/assessments/:assessmentId/attestations `{ controlId, result, note? }` → `{ register }`
 * ([101], T06): the compliance owner or a contributor, signed in, attests one applicable control of a draft. Satisfied
 * needs current evidence a person reviewed and no open finding: a file alone is a 400.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; assessmentId: string}>}): Promise<Response> {
  const {id, assessmentId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      ok({register: await attestControl(db, workspaceId, id, assessmentId, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.cimaAssessments, id}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
