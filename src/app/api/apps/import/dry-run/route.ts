import {API_QUERY, CSV_IMPORT_MAX_BYTES} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {planAppImport} from '@/lib/services/app-csv';

/**
 * POST /api/apps/import/dry-run?onDuplicate=update|skip → `{ plan }` ([39]): the body is the CSV file. Says what an
 * import would do with each row (create, update, skip, or why it cannot), and writes nothing. Safe to repeat.
 */
export function POST(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, body}) => ok({plan: await planAppImport(db, workspaceId, body, new URL(request.url).searchParams.get(API_QUERY.onDuplicate))}),
    {isSafeToRepeat: true, maxBodyBytes: CSV_IMPORT_MAX_BYTES, isStrictUtf8: true},
  );
}
