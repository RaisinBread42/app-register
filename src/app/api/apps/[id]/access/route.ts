import {created, handle, jsonObject, ok} from '@/lib/api/http';
import {ACCESS_SOURCE, RESOURCE_KIND} from '@/lib/constants';
import {addAccess, listAccess} from '@/lib/services/app-access';

type Context = {params: Promise<{id: string}>};

/**
 * GET /api/apps/:id/access → `{ access: Access[] }` ([79]): who has access to the app, then the access marked removed
 * (the history). Names people, so it needs a signed-in user or a full-access key.
 */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId}) => ok({access: await listAccess(db, workspaceId, id)}));
}

/**
 * POST /api/apps/:id/access `{ personId | email + name, note }` → 201 `{ access }` ([79]): records that the person has
 * access to the app; someone new by email is added to People. Admins only (and an Admin's AI agent, recording what it
 * found); a full-access key may too. Needs an Idempotency-Key.
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session}) => {
      const source = session && !session.agentName ? ACCESS_SOURCE.manual : ACCESS_SOURCE.api;
      const access = await addAccess(db, workspaceId, id, jsonObject(body), actor, source);
      return created({access}, {kind: RESOURCE_KIND.access, id: access.id});
    },
    {isAdminRole: true},
  );
}
