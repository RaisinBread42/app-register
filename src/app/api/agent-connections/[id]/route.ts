import {handle, noContent} from '@/lib/api/http';
import {ForbiddenError} from '@/lib/services/errors';
import {revokeAgentSession} from '@/lib/services/agent-connections';

/** DELETE /api/agent-connections/:id → 204 ([59]): ends an AI agent's session at once (its user, or an Admin). A repeat changes nothing. */
export async function DELETE(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, session, actor}) => {
      if (!session) {
        throw new ForbiddenError('Sign in to disconnect an AI agent');
      }
      await revokeAgentSession(db, workspaceId, session, id, actor);
      return noContent();
    },
    {isRefusedToAgents: true},
  );
}
