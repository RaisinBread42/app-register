import {API_HEADER, DOWNLOAD_CSP, ENTITY_ACTION, NO_STORE, NOSNIFF} from '@/lib/constants';
import {file, handle} from '@/lib/api/http';
import {downloadReport} from '@/lib/services/cima-report-snapshots';

/**
 * GET /api/cima/entities/:id/report-downloads/:token → the report or the bundle ([106], AC4): once, for the person or key
 * the link was made for, while it lasts. Always an attachment, never sniffed, cached or run. An audit event records the
 * export with the file's name and SHA-256.
 */
export async function GET(request: Request, {params}: {params: Promise<{id: string; token: string}>}): Promise<Response> {
  const {id, token} = await params;
  return handle(
    request,
    async ({db, workspaceId, actor}) => {
      const {fileName, contentType, bytes} = await downloadReport(db, workspaceId, id, token, actor);
      return file(bytes, contentType, {
        [API_HEADER.contentDisposition]: `attachment; filename="${fileName}"`,
        [API_HEADER.contentTypeOptions]: NOSNIFF,
        [API_HEADER.cacheControl]: NO_STORE,
        [API_HEADER.contentSecurityPolicy]: DOWNLOAD_CSP,
      });
    },
    {entity: {id, action: ENTITY_ACTION.read}},
  );
}
