import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {setContractReminders} from '@/lib/services/cima-contracts';

/**
 * PATCH /api/cima/entities/:id/contract-reminders `{ offsetDays }` → `{ reminders }` ([98], AC4): how many days before
 * each agreement's notice deadline its reminders fall (the notice alerts' 90/60/30 until set). The compliance owner or a
 * tenant admin; an audit event with the earlier and new offsets.
 */
export async function PATCH(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      ok({reminders: await setContractReminders(db, workspaceId, id, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.contractReminders, id}),
    {entity: {id, action: ENTITY_ACTION.manage}},
  );
}
