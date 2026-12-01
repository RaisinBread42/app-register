import {RESOURCE_KIND} from '@/lib/constants';
import {created, handle, jsonObject, ok} from '@/lib/api/http';
import {getInvitation, inviteMember, listInvitations} from '@/lib/services/workspaces';

/** GET /api/workspace/invitations → `{ invitations }` ([81], Admin only): invitations not yet accepted or revoked, each with its expiry. */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok({invitations: await listInvitations(db, workspaceId)}), {isAdminOnly: true});
}

/**
 * POST /api/workspace/invitations `{ email, role }` → 201 `{ invitation }` ([81], Admin only). Always an invitation,
 * whether or not the email has an account: the answer is the same either way, so it tells nothing about who has one.
 * It becomes a membership only when an account with that email, verified by Cognito, signs in. With password sign-in
 * it is a 400: nothing there checks the email.
 */
export function POST(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      const id = await inviteMember(db, workspaceId, jsonObject(body), actor);
      return created({invitation: await getInvitation(db, workspaceId, id)}, {kind: RESOURCE_KIND.invitation, id});
    },
    {isAdminOnly: true},
  );
}
