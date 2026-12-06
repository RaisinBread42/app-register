import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, ok} from '@/lib/api/http';
import {archiveEvidence} from '@/lib/services/cima-evidence';

/**
 * POST /api/cima/entities/:id/evidence/:evidenceId/archive → `{ evidence }` ([95]): the compliance owner or a contributor
 * archives the evidence; it stays as history and stops counting for its controls. Archiving it again is a 400.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; evidenceId: string}>}): Promise<Response> {
  const {id, evidenceId} = await params;
  return handle(
    request,
    async ({db, workspaceId, actor, session, scopes}) =>
      ok({evidence: await archiveEvidence(db, workspaceId, id, evidenceId, actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.evidence, id: evidenceId}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
