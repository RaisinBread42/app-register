import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {reviewEvidence} from '@/lib/services/cima-evidence';

/**
 * POST /api/cima/entities/:id/evidence/:evidenceId/review `{ version }` → `{ evidence }` ([95], AC5): the compliance owner or
 * an independent reviewer, signed in, reviews the current version; never the person who added it, never a file before its
 * scan is clean. Only a reviewed version lets the evidence verify a control. An audit event.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; evidenceId: string}>}): Promise<Response> {
  const {id, evidenceId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      ok({evidence: await reviewEvidence(db, workspaceId, id, evidenceId, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.evidence, id: evidenceId}),
    {entity: {id, action: ENTITY_ACTION.approve}},
  );
}
