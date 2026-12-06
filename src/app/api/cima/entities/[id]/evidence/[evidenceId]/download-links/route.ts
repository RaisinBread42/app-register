import {ENTITY_ACTION} from '@/lib/constants';
import {handle, jsonObject, ok} from '@/lib/api/http';
import {createDownloadLink} from '@/lib/services/cima-evidence';

/**
 * POST /api/cima/entities/:id/evidence/:evidenceId/download-links `{ version? }` → `{ link: { url, expiresAt, version } }`
 * ([95], AC4, AC8): anyone with a role on the entity gets a short-lived, single-use link to download a version's file (the
 * current one unless `version` says), only once its scan is clean. Rate-limited per person.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; evidenceId: string}>}): Promise<Response> {
  const {id, evidenceId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      const {url, expiresAt, version} = await createDownloadLink(db, workspaceId, id, evidenceId, jsonObject(body ?? {}), actor);
      return ok({link: {url, expiresAt, version}});
    },
    {entity: {id, action: ENTITY_ACTION.read}, isSafeToRepeat: true},
  );
}
