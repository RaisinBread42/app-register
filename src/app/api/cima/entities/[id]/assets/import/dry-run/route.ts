import {API_QUERY, CSV_IMPORT_MAX_BYTES, ENTITY_ACTION} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {planAssetImport} from '@/lib/services/entity-assets';

/**
 * POST /api/cima/entities/:id/assets/import/dry-run?onDuplicate=update|skip → `{ plan }` ([96]): the body is the CSV file
 * (the applications columns and the CIMA columns). Says what each row would do, or why it cannot, and writes nothing.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body}) => ok({plan: await planAssetImport(db, workspaceId, id, body, new URL(request.url).searchParams.get(API_QUERY.onDuplicate))}),
    {isSafeToRepeat: true, maxBodyBytes: CSV_IMPORT_MAX_BYTES, isStrictUtf8: true, entity: {id, action: ENTITY_ACTION.record}},
  );
}
