import {ENTITY_ACTION, EVIDENCE_UPLOAD_MAX_BODY_BYTES, RESOURCE_KIND} from '@/lib/constants';
import {created, entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {configuredScanner} from '@/lib/clamav';
import {addEvidence, listEvidence, scanPendingEvidence, type EvidenceView} from '@/lib/services/cima-evidence';

type Context = {params: Promise<{id: string}>};

/**
 * GET /api/cima/entities/:id/evidence → `{ evidence, retention, isScannerSetUp }` ([95]): the entity's evidence records with
 * every version (never the files), and its retention per measure; anyone with a role on the entity.
 */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId}) => ok({...(await listEvidence(db, workspaceId, id)), isScannerSetUp: configuredScanner() !== null}), {
    entity: {id, action: ENTITY_ACTION.read},
  });
}

/**
 * POST /api/cima/entities/:id/evidence `{ title, source?, scope?, ownerUserId?, classification?, collectedOn, expiresOn,
 * url | file: { name, contentBase64 }, controlIds?, assetIds? }` → 201 `{ evidence }` ([95]): the compliance owner or a
 * contributor adds evidence. A file is checked (type, size, name) and waits for its malware scan, which runs on it once
 * the upload is saved when a scanner is set up.
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) => {
      const evidence = await addEvidence(db, workspaceId, id, jsonObject(body), actor, entityCaller({session, scopes}));
      return created({evidence}, {kind: RESOURCE_KIND.evidence, id: evidence.id});
    },
    {
      entity: {id, action: ENTITY_ACTION.record},
      maxBodyBytes: EVIDENCE_UPLOAD_MAX_BODY_BYTES,
      afterCommit: ({db, workspaceId}, result) => scanPendingEvidence(db, workspaceId, id, configuredScanner(), (result.body as {evidence: EvidenceView}).evidence.id),
    },
  );
}
