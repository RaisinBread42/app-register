import {handle, ok, signedInPerson} from '@/lib/api/http';
import {listMyInvitations} from '@/lib/services/workspaces';

/**
 * GET /api/invitations → `{ invitations }` ([111]): the signed-in person's own open invitations (the workspace's name and
 * the role), to join with POST /api/invitations/:id/accept. Only for an email Cognito verified; none with password
 * sign-in. A person signed in themselves only: never an API key or an AI agent.
 */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, session}) => ok({invitations: await listMyInvitations(db, signedInPerson(session).userId)}), {isRefusedToAgents: true});
}
