import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, ok} from '@/lib/api/http';
import {closeFinding} from '@/lib/services/cima-findings';

/**
 * POST /api/cima/entities/:id/findings/:findingId/close → `{ finding }` ([95], T10): the compliance owner or an independent
 * reviewer, signed in, closes the finding on a passing retest or its rationale, never one they recorded or wrote. With
 * neither it fails. An audit event.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; findingId: string}>}): Promise<Response> {
  const {id, findingId} = await params;
  return handle(
    request,
    async ({db, workspaceId, actor, session, scopes}) =>
      ok({finding: await closeFinding(db, workspaceId, id, findingId, actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.finding, id: findingId}),
    {entity: {id, action: ENTITY_ACTION.approve}},
  );
}
