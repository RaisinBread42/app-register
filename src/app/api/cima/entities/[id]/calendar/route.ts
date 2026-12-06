import {ENTITY_ACTION} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {calendarFilter, getCalendar} from '@/lib/services/cima-calendar';

/**
 * GET /api/cima/entities/:id/calendar?kind=&state= → `{ calendar }` ([102], AC1): every dated thing the entity owes,
 * read from its registers (assessment, vendor reviews, contract notices, testing, board reporting, remediation), each with
 * its recurrence, the clause its cadence cites or policy, and its state in the entity's time zone; the reminder offsets
 * and the latest deliveries. Filtered by kind and state. Anyone with a role on the entity.
 */
export async function GET(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId}) => ok({calendar: await getCalendar(db, workspaceId, id, calendarFilter(new URL(request.url).searchParams))}),
    {entity: {id, action: ENTITY_ACTION.read}},
  );
}
