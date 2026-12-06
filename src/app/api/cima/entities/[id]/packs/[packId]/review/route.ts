import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {reviewControlPack} from '@/lib/services/control-packs';

/**
 * POST /api/cima/entities/:id/packs/:packId/review `{ note }` → `{ pack }` ([94]): the compliance owner, signed in,
 * reviews the version's source mapping; their name, the date and the note are kept. An audit event.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; packId: string}>}): Promise<Response> {
  const {id, packId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      ok({pack: await reviewControlPack(db, workspaceId, id, packId, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.controlPack, id: packId}),
    {entity: {id, action: ENTITY_ACTION.manage}},
  );
}
