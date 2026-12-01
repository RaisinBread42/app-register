import {RESOURCE_KIND} from '@/lib/constants';
import {created, handle, jsonObject, ok, signedInPerson} from '@/lib/api/http';
import {createWorkspace, listMyWorkspaces} from '@/lib/services/workspaces';

/** GET /api/workspaces → `{ workspaces }` ([81]): every workspace the signed-in person belongs to, with their role in each. */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, session}) => ok({workspaces: await listMyWorkspaces(db, signedInPerson(session).userId)}), {isRefusedToAgents: true});
}

/**
 * POST /api/workspaces `{ name }` → 201 `{ workspace }` ([81]): creates a workspace with the signed-in person as its
 * Admin, and makes it the one their next session starts in. Move this session there with `POST /api/workspaces/:id/switch`.
 */
export function POST(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, body, session}) => {
      const workspace = await createWorkspace(db, signedInPerson(session).userId, jsonObject<{name?: unknown}>(body).name);
      return created({workspace: {id: workspace.id, name: workspace.name}}, {kind: RESOURCE_KIND.workspace, id: workspace.id});
    },
    {isRefusedToAgents: true},
  );
}
