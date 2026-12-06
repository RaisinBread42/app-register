import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {created, entityCaller, handle, jsonObject} from '@/lib/api/http';
import {loadControlPack} from '@/lib/services/control-packs';

/**
 * POST /api/cima/entities/:id/packs `{ packKey }` → 201 `{ pack }` ([94]): the compliance owner loads the latest version
 * of a pack, unreviewed. Refused for a licence the pack's instruments exclude. An audit event.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) => {
      const pack = await loadControlPack(db, workspaceId, id, jsonObject(body), actor, entityCaller({session, scopes}));
      return created({pack}, {kind: RESOURCE_KIND.controlPack, id: pack.id});
    },
    {entity: {id, action: ENTITY_ACTION.manage}},
  );
}
