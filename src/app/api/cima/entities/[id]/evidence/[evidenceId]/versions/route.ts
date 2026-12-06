import {ENTITY_ACTION, EVIDENCE_UPLOAD_MAX_BODY_BYTES, RESOURCE_KIND} from '@/lib/constants';
import {created, entityCaller, handle, jsonObject} from '@/lib/api/http';
import {configuredScanner} from '@/lib/clamav';
import {replaceEvidence, scanPendingEvidence} from '@/lib/services/cima-evidence';

/**
 * POST /api/cima/entities/:id/evidence/:evidenceId/versions `{ collectedOn, expiresOn, url | file }` → 201 `{ evidence }`
 * ([95], T10): the compliance owner or a contributor replaces the evidence with a new version; earlier versions keep their
 * checksum. A file waits for its malware scan, as on upload.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; evidenceId: string}>}): Promise<Response> {
  const {id, evidenceId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      created({evidence: await replaceEvidence(db, workspaceId, id, evidenceId, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.evidence, id: evidenceId}),
    {
      entity: {id, action: ENTITY_ACTION.record},
      maxBodyBytes: EVIDENCE_UPLOAD_MAX_BODY_BYTES,
      afterCommit: ({db, workspaceId}) => scanPendingEvidence(db, workspaceId, id, configuredScanner(), evidenceId),
    },
  );
}
