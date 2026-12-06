import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {setRetention} from '@/lib/services/cima-evidence';

/**
 * POST /api/cima/entities/:id/evidence-retention `{ measure, retentionMonths }` → `{ retention }` ([95], AC7): the
 * compliance owner, signed in, sets how many months evidence of one measure is kept after it expires. An audit event.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      ok({retention: await setRetention(db, workspaceId, id, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.evidenceRetention, id}),
    {entity: {id, action: ENTITY_ACTION.manage}},
  );
}
