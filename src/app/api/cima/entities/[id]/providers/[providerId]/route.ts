import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {getProvider, updateProvider} from '@/lib/services/cima-providers';

type Context = {params: Promise<{id: string; providerId: string}>};

/** GET /api/cima/entities/:id/providers/:providerId → `{ provider }` ([97]): with its apps, arrangements and history. */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id, providerId} = await params;
  return handle(request, async ({db, workspaceId}) => ok({provider: await getProvider(db, workspaceId, providerId, id)}), {entity: {id, action: ENTITY_ACTION.read}});
}

/** PATCH /api/cima/entities/:id/providers/:providerId `{ legalName?, services?, isAffiliate? }` → `{ provider }` ([97]): only the fields sent change; an audit event naming them. */
export async function PATCH(request: Request, {params}: Context): Promise<Response> {
  const {id, providerId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      ok({provider: await updateProvider(db, workspaceId, id, providerId, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.cimaProvider, id: providerId}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
