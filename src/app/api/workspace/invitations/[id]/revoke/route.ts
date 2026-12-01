import {RESOURCE_KIND} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {getInvitation, revokeInvitation} from '@/lib/services/workspaces';

/**
 * POST /api/workspace/invitations/:id/revoke → `{ invitation }` ([81], Admin only): the invitation can never be
 * accepted; an audit event. Revoking it again changes nothing; an accepted invitation is a 400.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, actor}) => {
      await revokeInvitation(db, workspaceId, id, actor);
      return ok({invitation: await getInvitation(db, workspaceId, id)}, {kind: RESOURCE_KIND.invitation, id});
    },
    {isAdminOnly: true},
  );
}
