import {ENTITY_ACTION} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {reportSummaries} from '@/lib/services/cima-report-snapshots';

/**
 * GET /api/cima/entities/:id/reports → `{ asOf, reports: [{ kind, title, rowCount, gapCount }] }` ([106], AC1): the nine
 * inspection reports of the entity's current state, with how many records and gaps each holds. Anyone with a role on the
 * entity, or a tenant admin.
 */
export async function GET(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId}) => ok(await reportSummaries(db, workspaceId, id)), {entity: {id, action: ENTITY_ACTION.read}});
}
