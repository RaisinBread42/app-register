import {API_HEADER, DOWNLOAD_CSP, ENTITY_ACTION, NO_STORE, NOSNIFF, OCTET_STREAM} from '@/lib/constants';
import {file, handle} from '@/lib/api/http';
import {downloadEvidence} from '@/lib/services/cima-evidence';

/**
 * GET /api/cima/entities/:id/evidence-downloads/:token → the file ([95], AC4): once, for the person or key the link was
 * made for, while it lasts and the file is clean. Always an attachment of a generic type, never sniffed, cached or run.
 * An audit event records the download.
 */
export async function GET(request: Request, {params}: {params: Promise<{id: string; token: string}>}): Promise<Response> {
  const {id, token} = await params;
  return handle(
    request,
    async ({db, workspaceId, actor}) => {
      const {fileName, bytes} = await downloadEvidence(db, workspaceId, id, token, actor);
      return file(bytes, OCTET_STREAM, {
        [API_HEADER.contentDisposition]: `attachment; filename="${fileName}"`,
        [API_HEADER.contentTypeOptions]: NOSNIFF,
        [API_HEADER.cacheControl]: NO_STORE,
        [API_HEADER.contentSecurityPolicy]: DOWNLOAD_CSP,
      });
    },
    {entity: {id, action: ENTITY_ACTION.read}},
  );
}
