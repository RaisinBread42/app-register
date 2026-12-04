import {handle, stream} from '@/lib/api/http';
import {ZIP_CONTENT_TYPE} from '@/lib/constants';
import {exportWorkspaceStream} from '@/lib/services/workspace-export';

/**
 * GET /api/workspace/export → a ZIP of CSV files, one per table, every record of this workspace ([41], Admin only).
 * Password, key and session token hashes are never included. Each export is an audit event (`workspace.exported`).
 * [55] The ZIP is streamed: rows are read in batches and written as they come; the body is not buffered.
 */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId, actor}) => stream(exportWorkspaceStream(db, workspaceId, actor), ZIP_CONTENT_TYPE), {isAdminOnly: true});
}
