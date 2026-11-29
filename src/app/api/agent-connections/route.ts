import {created, handle, handlePublic, jsonObject, ok} from '@/lib/api/http';
import {ForbiddenError} from '@/lib/services/errors';
import {listAgentSessions, startAgentRequest} from '@/lib/services/agent-connections';
import {agentApprovalUrl} from '@/lib/public-origin';

/**
 * POST /api/agent-connections `{ agentName? }` → 201 `{ request: { userCode, approveUrl, pollToken, expiresAt,
 * pollIntervalSeconds } }` ([59]). No token needed: an AI agent asks to connect and shows its user `approveUrl` and the
 * code. Nothing is granted until a signed-in user approves it. The agent keeps `pollToken` to itself.
 */
export function POST(request: Request): Promise<Response> {
  return handlePublic(request, async ({db, body}) => {
    // The body is optional: an agent that sends none is called "AI agent".
    const started = await startAgentRequest(db, body.trim() === '' ? {} : jsonObject(body));
    return created({request: {...started, approveUrl: agentApprovalUrl(request, started.userCode)}});
  });
}

/** GET /api/agent-connections → `{ sessions }`: AI agents connected now (an Admin sees everyone's, a Member their own). */
export function GET(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, session}) => {
      if (!session) {
        throw new ForbiddenError('Sign in to see the AI agents connected for you');
      }
      return ok({sessions: await listAgentSessions(db, workspaceId, session)});
    },
    {isRefusedToAgents: true},
  );
}
