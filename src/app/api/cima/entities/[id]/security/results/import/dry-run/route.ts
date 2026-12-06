import {CSV_IMPORT_MAX_BYTES, ENTITY_ACTION} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {planSecurityImport} from '@/lib/services/cima-security-import';

/**
 * POST /api/cima/entities/:id/security/results/import/dry-run → `{ plan }` ([103]): the body is the CSV file of outside
 * scanner and test results. Says what each row would do (add, retest an open finding, already imported) or why it cannot,
 * and writes nothing.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId, body, actor}) => ok({plan: await planSecurityImport(db, workspaceId, id, body, actor)}), {
    isSafeToRepeat: true,
    maxBodyBytes: CSV_IMPORT_MAX_BYTES,
    isStrictUtf8: true,
    entity: {id, action: ENTITY_ACTION.record},
  });
}
