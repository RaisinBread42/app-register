import {entityReader, handle, jsonObject, ok} from '@/lib/api/http';
import {RESOURCE_KIND} from '@/lib/constants';
import {handOver} from '@/lib/services/leavers';

/**
 * POST /api/people/:id/hand-over `{ toPersonId, items? }` → `{ footprint }` ([79]): hands the person's applications (as
 * owner or backup) and open notices to one active person: the items named, or all of them. An app is never left without
 * an owner, and nothing goes to someone who has left. Admins only, signed in themselves (or a full-access key).
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) => {
      const footprint = await handOver(db, workspaceId, id, jsonObject(body), actor, entityReader({session, scopes}));
      return ok({footprint}, {kind: RESOURCE_KIND.handOver, id: footprint.person.id});
    },
    {isAdminOnly: true},
  );
}
