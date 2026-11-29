import {handle, jsonObject, ok} from '@/lib/api/http';
import {ForbiddenError} from '@/lib/services/errors';
import {decideAgentRequest} from '@/lib/services/agent-connections';

/**
 * POST /api/agent-connections/requests/:code/decision `{ decision: approve | deny }` → `{ request }` ([59]): the
 * signed-in user answers an AI agent's request. Approving lets the agent act as this user, with fewer rights, for an
 * hour, and is an audit event. Answering again the same way changes nothing, so no Idempotency-Key is needed.
 */
export async function POST(request: Request, {params}: {params: Promise<{code: string}>}): Promise<Response> {
  const {code} = await params;
  return handle(
    request,
    async ({db, workspaceId, session, actor, body}) => {
      if (!session) {
        throw new ForbiddenError('Sign in to answer an AI agent');
      }
      return ok({request: await decideAgentRequest(db, workspaceId, session, code, jsonObject(body), actor)});
    },
    {isSafeToRepeat: true, isRefusedToAgents: true},
  );
}
