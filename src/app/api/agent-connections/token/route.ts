import {handlePublic, jsonObject, ok} from '@/lib/api/http';
import {pickUpAgentSession} from '@/lib/services/agent-connections';

/**
 * POST /api/agent-connections/token `{ pollToken }` → `{ status, token?, expiresAt? }` ([59]). No token needed: the agent
 * asks with the secret it was given. `pending` until its user answers; `approved` comes with the session token once;
 * `denied`, `expired` and `delivered` (already collected) come with none.
 */
export function POST(request: Request): Promise<Response> {
  return handlePublic(request, async ({db, body}) => ok(await pickUpAgentSession(db, jsonObject(body))));
}
