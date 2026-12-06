import {handle, ok} from '@/lib/api/http';
import {listConnectedSources} from '@/lib/services/connected-sources';

/**
 * GET /api/settings/connected-sources → `{ sources }` ([88], Admin only): every connected source (code-host tokens not
 * revoked, Azure, Microsoft Entra ID, deploy reports, AI assistants over MCP) with its status, last sync, next run and how
 * many active applications it feeds, failing ones first. Never a secret.
 */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok({sources: await listConnectedSources(db, workspaceId)}), {isAdminOnly: true});
}
