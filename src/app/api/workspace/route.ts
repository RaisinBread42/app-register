import {API_KEY_SCOPE, RESOURCE_KIND} from '@/lib/constants';
import {handle, jsonObject, ok} from '@/lib/api/http';
import {getWorkspace, renameWorkspace} from '@/lib/services/workspaces';

/**
 * GET /api/workspace → `{ workspace: { id, name } }` ([81]): the workspace this session or key works in. An AI agent
 * reads it to tell its person where it will save, before it saves anything.
 */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok({workspace: await getWorkspace(db, workspaceId)}), {requiredScope: API_KEY_SCOPE.appsRead});
}

/** PATCH /api/workspace `{ name }` → `{ workspace }` ([81], Admin only): renames the workspace; an audit event. */
export function PATCH(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      const workspace = await renameWorkspace(db, workspaceId, jsonObject<{name?: unknown}>(body).name, actor);
      return ok({workspace}, {kind: RESOURCE_KIND.workspace, id: workspace.id});
    },
    {isAdminOnly: true},
  );
}
