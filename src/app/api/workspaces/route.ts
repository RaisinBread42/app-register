import {API_HEADER} from '@/lib/constants';
import {created, handle, jsonObject, ok, signedInPerson} from '@/lib/api/http';
import {visitorAddress} from '@/lib/rate-limit';
import {requiredIdempotencyKey} from '@/lib/services/idempotency';
import {createWorkspace, listMyWorkspaces} from '@/lib/services/workspaces';

/** GET /api/workspaces → `{ workspaces }` ([81]): every workspace the signed-in person belongs to, with their role in each. */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, session}) => ok({workspaces: await listMyWorkspaces(db, signedInPerson(session).userId)}), {isRefusedToAgents: true});
}

/**
 * POST /api/workspaces `{ name }` → 201 `{ workspace }` ([81]): creates a workspace with the signed-in person as its
 * Admin, and makes it the one their next session starts in. Move this session there with `POST /api/workspaces/:id/switch`.
 * The Idempotency-Key is the person's own, not the workspace's: a repeat by them answers with the first workspace,
 * even after their session moved into it, so it is kept with the workspace instead of in the current workspace's keys.
 * [111] Rate limited per person, per visitor address (the last X-Forwarded-For entry) and for everyone together: 429
 * with Retry-After. Only a workspace actually made counts: a refused name or a repeat costs nothing.
 */
export function POST(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, body, session}) => {
      const key = request.headers.get(API_HEADER.idempotencyKey);
      requiredIdempotencyKey(key);
      const visitor = visitorAddress(request.headers.get(API_HEADER.forwardedFor));
      const workspace = await createWorkspace(db, signedInPerson(session).userId, jsonObject<{name?: unknown}>(body).name, key, new Date(), visitor);
      return created({workspace: {id: workspace.id, name: workspace.name}});
    },
    {isSafeToRepeat: true, isRefusedToAgents: true},
  );
}
