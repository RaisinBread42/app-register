import {file, handle} from '@/lib/api/http';
import {ZIP_CONTENT_TYPE} from '@/lib/constants';
import {exportWorkspace} from '@/lib/services/workspace-export';

/**
 * GET /api/workspace/export → a ZIP of CSV files, one per table, every record of this workspace ([41], Admin only).
 * Password, key and session token hashes are never included. Each export is an audit event (`workspace.exported`).
 */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId, actor}) => file(await exportWorkspace(db, workspaceId, actor), ZIP_CONTENT_TYPE), {isAdminOnly: true});
}
