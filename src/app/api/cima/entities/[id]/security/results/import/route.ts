import {API_QUERY, CSV_IMPORT_MAX_BYTES, ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, ok} from '@/lib/api/http';
import {commitSecurityImport} from '@/lib/services/cima-security-import';

/**
 * POST /api/cima/entities/:id/security/results/import?planHash= → `{ import }` ([103]): the body is the same CSV file as the
 * dry run. Saves its results (a fail opens a finding; a result about an open finding retests it) and skips rows already
 * imported; refuses (400) when the file or the register changed since the dry run, or while any row has an error.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  const planHash = new URL(request.url).searchParams.get(API_QUERY.planHash);
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) => {
      const counts = await commitSecurityImport(db, workspaceId, id, body, planHash, actor, entityCaller({session, scopes}));
      return ok({import: counts}, {kind: RESOURCE_KIND.securityImport, id, counts});
    },
    {maxBodyBytes: CSV_IMPORT_MAX_BYTES, isStrictUtf8: true, entity: {id, action: ENTITY_ACTION.record}},
  );
}
