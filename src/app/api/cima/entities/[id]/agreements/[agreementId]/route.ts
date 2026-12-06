import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {getAgreement, updateAgreement} from '@/lib/services/cima-contracts';

type Context = {params: Promise<{id: string; agreementId: string}>};

/** GET /api/cima/entities/:id/agreements/:agreementId → `{ agreement }` ([98]): with every version and its clause review, and its history. */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id, agreementId} = await params;
  return handle(request, async ({db, workspaceId}) => ok({agreement: await getAgreement(db, workspaceId, agreementId, id)}), {entity: {id, action: ENTITY_ACTION.read}});
}

/** PATCH /api/cima/entities/:id/agreements/:agreementId `{ title?, ownerId?, arrangementIds? }` → `{ agreement }` ([98]): only the fields sent change; an audit event per field. */
export async function PATCH(request: Request, {params}: Context): Promise<Response> {
  const {id, agreementId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      ok({agreement: await updateAgreement(db, workspaceId, id, agreementId, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.cimaAgreement, id: agreementId}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
