import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {created, entityCaller, handle, jsonObject} from '@/lib/api/http';
import {addAssetEvidence} from '@/lib/services/entity-assets';

/** POST /api/cima/entities/:id/assets/:assetId/evidence `{ url, label }` → 201 `{ asset }` ([96]): adds a link to evidence about the asset. */
export async function POST(request: Request, {params}: {params: Promise<{id: string; assetId: string}>}): Promise<Response> {
  const {id, assetId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      created({asset: await addAssetEvidence(db, workspaceId, id, assetId, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.entityAsset, id: assetId}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
