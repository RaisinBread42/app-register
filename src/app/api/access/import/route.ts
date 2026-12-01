import {API_QUERY, CSV_IMPORT_MAX_BYTES, RESOURCE_KIND} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {commitAccessImport} from '@/lib/services/access-csv';

/**
 * POST /api/access/import?planHash= → `{ import }` ([79]): the same CSV file as the dry run, and its `planHash`. Applies
 * that plan in one transaction, or refuses (400) if the file or the register changed since, or a row has an error.
 * Admins only. A repeat with the same Idempotency-Key answers the same counts.
 */
export function POST(request: Request): Promise<Response> {
  const planHash = new URL(request.url).searchParams.get(API_QUERY.planHash);
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      const counts = await commitAccessImport(db, workspaceId, body, planHash, actor);
      return ok({import: counts}, {kind: RESOURCE_KIND.accessImport, id: workspaceId, counts});
    },
    {maxBodyBytes: CSV_IMPORT_MAX_BYTES, isStrictUtf8: true, isAdminOnly: true},
  );
}
