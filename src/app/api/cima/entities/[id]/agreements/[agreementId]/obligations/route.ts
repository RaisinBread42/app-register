import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {created, entityCaller, handle, jsonObject} from '@/lib/api/http';
import {addObligation} from '@/lib/services/cima-contracts';

/** POST /api/cima/entities/:id/agreements/:agreementId/obligations `{ description, ownerId, dueOn }` → 201 `{ agreement }` ([98], AC4): an obligation with an owner and a due date. */
export async function POST(request: Request, {params}: {params: Promise<{id: string; agreementId: string}>}): Promise<Response> {
  const {id, agreementId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      created({agreement: await addObligation(db, workspaceId, id, agreementId, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.cimaAgreement, id: agreementId}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
