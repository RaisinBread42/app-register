import {RESOURCE_KIND} from '@/lib/constants';
import {handle, jsonObject, noContent, ok} from '@/lib/api/http';
import {changeRole, getUser, removeUser} from '@/lib/services/users';

type Context = {params: Promise<{id: string}>};

/** PATCH /api/users/:id `{ role }` → `{ user }` ([37], Admin only). The last Admin cannot be made a Member. */
export async function PATCH(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      await changeRole(db, workspaceId, id, jsonObject<{role?: unknown}>(body), actor);
      return ok({user: await getUser(db, workspaceId, id)}, {kind: RESOURCE_KIND.user, id});
    },
    {isAdminOnly: true},
  );
}

/** DELETE /api/users/:id → 204 ([37], Admin only): removes their access and ends their sessions here. The last Admin cannot be removed. */
export async function DELETE(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, actor}) => {
      await removeUser(db, workspaceId, id, actor);
      return noContent();
    },
    {isAdminOnly: true},
  );
}
