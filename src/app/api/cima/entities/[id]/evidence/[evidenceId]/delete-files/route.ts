import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, ok} from '@/lib/api/http';
import {deleteEvidenceFiles} from '@/lib/services/cima-evidence';

/**
 * POST /api/cima/entities/:id/evidence/:evidenceId/delete-files → `{ evidence }` ([95], AC7, T10): the compliance owner,
 * signed in, deletes the stored files of evidence past its retention; refused on legal hold or while a retention period is
 * not set. The records, checksums and history stay.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; evidenceId: string}>}): Promise<Response> {
  const {id, evidenceId} = await params;
  return handle(
    request,
    async ({db, workspaceId, actor, session, scopes}) =>
      ok({evidence: await deleteEvidenceFiles(db, workspaceId, id, evidenceId, actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.evidence, id: evidenceId}),
    {entity: {id, action: ENTITY_ACTION.manage}},
  );
}
