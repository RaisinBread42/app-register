import {CSV_CONTENT_TYPE} from '@/lib/constants';
import {handle, text} from '@/lib/api/http';
import {exportAppsCsv} from '@/lib/services/app-csv';

/**
 * GET /api/apps/export → the active applications as CSV ([39]), with stable headers and cells safe from spreadsheet
 * formulas. It holds owners' emails, so like the People routes it needs a signed-in user or an unrestricted key.
 */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => text(await exportAppsCsv(db, workspaceId), CSV_CONTENT_TYPE));
}
