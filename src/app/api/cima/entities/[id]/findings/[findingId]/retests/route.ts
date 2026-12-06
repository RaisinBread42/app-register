import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {created, entityCaller, handle, jsonObject} from '@/lib/api/http';
import {recordRetest} from '@/lib/services/cima-findings';

/**
 * POST /api/cima/entities/:id/findings/:findingId/retests `{ result, testedOn, note?, evidenceId? }` → 201 `{ finding }`
 * ([95], T10): the compliance owner or a contributor records a retest of an open finding. An audit event.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; findingId: string}>}): Promise<Response> {
  const {id, findingId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      created({finding: await recordRetest(db, workspaceId, id, findingId, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.finding, id: findingId}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
