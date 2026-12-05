import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {created, handle, jsonObject, ok} from '@/lib/api/http';
import {grantEntityRole, listEntityRoles} from '@/lib/services/legal-entities';

type Context = {params: Promise<{id: string}>};

/** GET /api/cima/entities/:id/roles → `{ roles }` ([93]): who holds which role on the entity, by name. */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId}) => ok({roles: await listEntityRoles(db, workspaceId, id)}), {entity: {id, action: ENTITY_ACTION.read}});
}

/** POST /api/cima/entities/:id/roles `{ userId, role }` → 201 `{ role }` ([93], Admin only): gives a member of the workspace a role; an audit event. */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      const role = await grantEntityRole(db, workspaceId, id, jsonObject(body), actor);
      return created({role}, {kind: RESOURCE_KIND.entityRole, id: role.id});
    },
    {isAdminOnly: true, entity: {id, action: ENTITY_ACTION.manage}},
  );
}
