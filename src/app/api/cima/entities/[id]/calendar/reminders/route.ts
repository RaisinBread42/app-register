import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {setCalendarReminders} from '@/lib/services/cima-calendar';

/**
 * PATCH /api/cima/entities/:id/calendar/reminders `{ offsetDays }` → `{ reminders }` ([102], F11): how many days before
 * each calendar task's due day its reminders fall (90/60/30 until set; contract notices keep the contract reminders).
 * The compliance owner or a tenant admin; an audit event with the earlier and new offsets.
 */
export async function PATCH(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      ok({reminders: await setCalendarReminders(db, workspaceId, id, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.calendarReminders, id}),
    {entity: {id, action: ENTITY_ACTION.manage}},
  );
}
