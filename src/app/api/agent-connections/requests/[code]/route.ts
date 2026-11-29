import {handle, ok} from '@/lib/api/http';
import {ForbiddenError} from '@/lib/services/errors';
import {getAgentRequest} from '@/lib/services/agent-connections';

/** GET /api/agent-connections/requests/:code → `{ request: { userCode, agentName, status, expiresAt } }` ([59]): what the approval page shows. */
export async function GET(request: Request, {params}: {params: Promise<{code: string}>}): Promise<Response> {
  const {code} = await params;
  return handle(
    request,
    async ({db, workspaceId, session}) => {
      if (!session) {
        throw new ForbiddenError('Sign in to answer an AI agent');
      }
      return ok({request: await getAgentRequest(db, code, {userId: session.userId, workspaceId})});
    },
    {isRefusedToAgents: true},
  );
}
