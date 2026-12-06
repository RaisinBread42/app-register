import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {setLegalHold} from '@/lib/services/cima-evidence';

/**
 * POST /api/cima/entities/:id/evidence/:evidenceId/legal-hold `{ isOnHold, reason? }` → `{ evidence }` ([95], AC7): the
 * compliance owner, signed in, puts the evidence on legal hold (with a reason) or takes it off. An audit event.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; evidenceId: string}>}): Promise<Response> {
  const {id, evidenceId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      ok({evidence: await setLegalHold(db, workspaceId, id, evidenceId, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.evidence, id: evidenceId}),
    {entity: {id, action: ENTITY_ACTION.manage}},
  );
}
