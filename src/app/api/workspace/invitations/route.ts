import {RESOURCE_KIND} from '@/lib/constants';
import {created, handle, jsonObject, ok} from '@/lib/api/http';
import {getUser} from '@/lib/services/users';
import {getInvitation, inviteMember, listInvitations} from '@/lib/services/workspaces';

/** GET /api/workspace/invitations → `{ invitations }` ([81], Admin only): the open invitations to this workspace. */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok({invitations: await listInvitations(db, workspaceId)}), {isAdminOnly: true});
}

/**
 * POST /api/workspace/invitations `{ email, role }` → 201 `{ user }` or `{ invitation }` ([81], Admin only). Someone who
 * already has an account becomes a member at once (`user`); anyone else gets an open invitation (`invitation`), which
 * becomes a membership the first time they sign in with that email.
 */
export function POST(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      const result = await inviteMember(db, workspaceId, jsonObject(body), actor);
      if (result.userId) {
        return created({user: await getUser(db, workspaceId, result.userId)}, {kind: RESOURCE_KIND.user, id: result.userId});
      }
      const id = result.invitationId as string;
      return created({invitation: await getInvitation(db, workspaceId, id)}, {kind: RESOURCE_KIND.invitation, id});
    },
    {isAdminOnly: true},
  );
}

