import {CSV_CONTENT_TYPE, ENTITY_ACTION} from '@/lib/constants';
import {handle, text} from '@/lib/api/http';
import {exportProvidersCsv} from '@/lib/services/cima-providers';

/**
 * GET /api/cima/entities/:id/providers/export → the outsourcing register as CSV ([97], T03): every active arrangement,
 * unknown materiality written as "unknown", with its gaps; owners by name only; cells safe from spreadsheet formulas.
 * Anyone with a role on the entity, or a tenant admin.
 */
export async function GET(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId}) => text(await exportProvidersCsv(db, workspaceId, id), CSV_CONTENT_TYPE), {entity: {id, action: ENTITY_ACTION.read}});
}
