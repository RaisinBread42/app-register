import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {linkProviderApps} from '@/lib/services/cima-providers';

/**
 * POST /api/cima/entities/:id/providers/:providerId/apps `{ appIds }` → `{ provider }` ([97], AC4): a person confirms
 * apps from the register as relying on the provider; an audit event per new link. The apps are not changed.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; providerId: string}>}): Promise<Response> {
  const {id, providerId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      ok({provider: await linkProviderApps(db, workspaceId, id, providerId, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.cimaProvider, id: providerId}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
