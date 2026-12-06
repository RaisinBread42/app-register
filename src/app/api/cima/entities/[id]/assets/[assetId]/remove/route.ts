import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, ok} from '@/lib/api/http';
import {removeEntityAsset} from '@/lib/services/entity-assets';

/** POST /api/cima/entities/:id/assets/:assetId/remove → `{ asset }` ([96]): the application stops being the entity's asset; the link stays as history. */
export async function POST(request: Request, {params}: {params: Promise<{id: string; assetId: string}>}): Promise<Response> {
  const {id, assetId} = await params;
  return handle(
    request,
    async ({db, workspaceId, actor, session, scopes}) => ok({asset: await removeEntityAsset(db, workspaceId, id, assetId, actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.entityAsset, id: assetId}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
