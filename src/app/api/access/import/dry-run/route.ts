import {CSV_IMPORT_MAX_BYTES} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {planAccessImport} from '@/lib/services/access-csv';

/**
 * POST /api/access/import/dry-run → `{ plan }` ([79]): the body is a CSV file of who has access to which application.
 * Says what an import would do with each row (add, skip as already recorded, or why it cannot), writing nothing.
 * Admins only. Safe to repeat.
 */
export function POST(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId, body}) => ok({plan: await planAccessImport(db, workspaceId, body)}), {
    isSafeToRepeat: true,
    maxBodyBytes: CSV_IMPORT_MAX_BYTES,
    isStrictUtf8: true,
    isAdminOnly: true,
  });
}
