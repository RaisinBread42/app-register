import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {created, entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {linkEntityAsset, listEntityAssets} from '@/lib/services/entity-assets';

type Context = {params: Promise<{id: string}>};

/** GET /api/cima/entities/:id/assets → `{ assets, orphans }` ([96]): the entity's asset register and its orphans; anyone with a role on it. */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId}) => ok(await listEntityAssets(db, workspaceId, id)), {entity: {id, action: ENTITY_ACTION.read}});
}

/** POST /api/cima/entities/:id/assets `{ appId, …facts }` → 201 `{ asset }` ([96]): links an application of the register to the entity; the compliance owner or a contributor. */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) => {
      const asset = await linkEntityAsset(db, workspaceId, id, jsonObject(body), actor, entityCaller({session, scopes}));
      return created({asset}, {kind: RESOURCE_KIND.entityAsset, id: asset.id});
    },
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
