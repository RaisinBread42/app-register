import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {updateFinding} from '@/lib/services/cima-findings';

/**
 * PATCH /api/cima/entities/:id/findings/:findingId `{ title?, severity?, source?, action?, ownerUserId?, dueOn?, controlIds?,
 * closureRationale? }` → `{ finding }` ([95]): the compliance owner or a contributor changes the fields sent of an open
 * finding; a closure rationale needs a signed-in person. An audit event per field.
 */
export async function PATCH(request: Request, {params}: {params: Promise<{id: string; findingId: string}>}): Promise<Response> {
  const {id, findingId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      ok({finding: await updateFinding(db, workspaceId, id, findingId, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.finding, id: findingId}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
