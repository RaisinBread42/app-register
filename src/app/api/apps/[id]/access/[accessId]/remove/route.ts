import {handle, jsonObject, ok} from '@/lib/api/http';
import {RESOURCE_KIND} from '@/lib/constants';
import {markAccessRemoved} from '@/lib/services/app-access';

/**
 * POST /api/apps/:id/access/:accessId/remove `{ reason }` → `{ access }` ([79]): marks the access removed, with who,
 * when and why. App Register does not revoke it anywhere: remove it in the system first. The row stays in the history;
 * a repeat changes nothing. Admins only, signed in themselves (or a full-access key).
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; accessId: string}>}): Promise<Response> {
  const {id, accessId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      const access = await markAccessRemoved(db, workspaceId, id, accessId, jsonObject(body), actor);
      return ok({access}, {kind: RESOURCE_KIND.access, id: access.id});
    },
    {isAdminOnly: true},
  );
}
