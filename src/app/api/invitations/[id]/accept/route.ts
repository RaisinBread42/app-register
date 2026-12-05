import {handle, ok, signedInPerson} from '@/lib/api/http';
import {acceptInvitation} from '@/lib/services/workspaces';

/**
 * POST /api/invitations/:id/accept → `{ workspace }` ([111]): the signed-in person joins the workspace of one of their own
 * open invitations, with its role; the session stays where it is (move it with POST /api/workspaces/:id/switch). Only
 * an open, unexpired invitation to the person's email, verified by Cognito: anything else (someone else's, used,
 * revoked, expired or unknown) is the same 404. A repeat is that 404, so nothing is done twice and no Idempotency-Key is
 * needed. 400 with password sign-in. A person signed in themselves only: never an API key or an AI agent.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, session}) => {
      const workspace = await acceptInvitation(db, signedInPerson(session).userId, id);
      return ok({workspace: {id: workspace.id, name: workspace.name}});
    },
    {isSafeToRepeat: true, isRefusedToAgents: true},
  );
}
