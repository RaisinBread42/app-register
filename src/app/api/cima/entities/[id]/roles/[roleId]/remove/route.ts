import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, ok} from '@/lib/api/http';
import {removeEntityRole} from '@/lib/services/legal-entities';

/** POST /api/cima/entities/:id/roles/:roleId/remove → `{ role }` ([93], Admin only): the role stops granting anything at once; an audit event. */
export async function POST(request: Request, {params}: {params: Promise<{id: string; roleId: string}>}): Promise<Response> {
  const {id, roleId} = await params;
  return handle(
    request,
    async ({db, workspaceId, actor, session, scopes}) =>
      ok({role: await removeEntityRole(db, workspaceId, id, roleId, actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.entityRole, id: roleId}),
    {isAdminOnly: true, entity: {id, action: ENTITY_ACTION.manage}},
  );
}
