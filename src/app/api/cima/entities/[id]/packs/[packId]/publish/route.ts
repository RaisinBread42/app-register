import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {publishControlPack} from '@/lib/services/control-packs';

/**
 * POST /api/cima/entities/:id/packs/:packId/publish `{ markObligationsApplicable? }` → `{ pack }` ([94]): the compliance
 * owner, signed in, publishes a reviewed, in-force version. It becomes active, the one before is superseded and kept,
 * and a change report is recorded. An audit event.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; packId: string}>}): Promise<Response> {
  const {id, packId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      ok({pack: await publishControlPack(db, workspaceId, id, packId, body ? jsonObject(body) : {}, actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.controlPack, id: packId}),
    {entity: {id, action: ENTITY_ACTION.manage}},
  );
}
