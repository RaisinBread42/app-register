import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, ok} from '@/lib/api/http';
import {archiveLegalEntity} from '@/lib/services/legal-entities';

/** POST /api/cima/entities/:id/archive → `{ entity }` ([93], Admin only): archives the entity, which keeps its history; an audit event. */
export async function POST(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, actor, session, scopes}) => ok({entity: await archiveLegalEntity(db, workspaceId, id, actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.legalEntity, id}),
    {isAdminOnly: true, entity: {id, action: ENTITY_ACTION.manage}},
  );
}
