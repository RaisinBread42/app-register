import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {getEntityAsset, updateEntityAsset} from '@/lib/services/entity-assets';

type Context = {params: Promise<{id: string; assetId: string}>};

/** GET /api/cima/entities/:id/assets/:assetId → `{ asset }` ([96]): one asset of the entity; anyone with a role on it. */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id, assetId} = await params;
  return handle(request, async ({db, workspaceId}) => ok({asset: await getEntityAsset(db, workspaceId, assetId, id)}), {entity: {id, action: ENTITY_ACTION.read}});
}

/** PATCH /api/cima/entities/:id/assets/:assetId `{ any fact }` → `{ asset }` ([96]): changes the facts sent; the compliance owner or a contributor. */
export async function PATCH(request: Request, {params}: Context): Promise<Response> {
  const {id, assetId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      ok({asset: await updateEntityAsset(db, workspaceId, id, assetId, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.entityAsset, id: assetId}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
