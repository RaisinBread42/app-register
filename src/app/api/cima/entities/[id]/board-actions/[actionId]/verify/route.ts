import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, ok} from '@/lib/api/http';
import {verifyBoardAction} from '@/lib/services/cima-assessments';

/**
 * POST /api/cima/entities/:id/board-actions/:actionId/verify → `{ register }` ([101], T06): the compliance owner or an
 * independent reviewer, signed in, verifies a completed board action, which closes it. Never the person who completed it (403).
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; actionId: string}>}): Promise<Response> {
  const {id, actionId} = await params;
  return handle(
    request,
    async ({db, workspaceId, actor, session, scopes}) => ok({register: await verifyBoardAction(db, workspaceId, id, actionId, actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.cimaAssessments, id}),
    {entity: {id, action: ENTITY_ACTION.approve}},
  );
}
