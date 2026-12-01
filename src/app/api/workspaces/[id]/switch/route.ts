import {handle, ok, signedInPerson} from '@/lib/api/http';
import {switchWorkspace} from '@/lib/services/workspaces';

/**
 * POST /api/workspaces/:id/switch → `{ workspace }` ([81]): moves the signed-in person's session to another of their
 * workspaces; every later call works there. A workspace they are not a member of is a 404. Never an API key or an AI
 * agent: an agent is bound to the workspace it was approved for. Switching again to the same one changes nothing, so
 * no Idempotency-Key is needed.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, session}) => {
      const workspace = await switchWorkspace(db, signedInPerson(session).id, id);
      return ok({workspace: {id: workspace.id, name: workspace.name}});
    },
    {isSafeToRepeat: true, isRefusedToAgents: true},
  );
}
