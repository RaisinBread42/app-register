import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {updateObligation} from '@/lib/services/cima-contracts';

/**
 * PATCH /api/cima/entities/:id/obligations/:obligationId `{ description?, ownerId?, dueOn?, status?: "met", metOn? }` →
 * `{ agreement }` ([98], AC4): changes an open obligation, or records it met. A met obligation refuses every change (400).
 */
export async function PATCH(request: Request, {params}: {params: Promise<{id: string; obligationId: string}>}): Promise<Response> {
  const {id, obligationId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) => {
      const agreement = await updateObligation(db, workspaceId, id, obligationId, jsonObject(body), actor, entityCaller({session, scopes}));
      return ok({agreement}, {kind: RESOURCE_KIND.cimaAgreement, id: agreement.id});
    },
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
