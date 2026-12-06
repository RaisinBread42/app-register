import {ENTITY_ACTION} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {createReportLink} from '@/lib/services/cima-report-snapshots';

/**
 * POST /api/cima/entities/:id/report-links `{ snapshotId?, kind?, format, isRedacted? }` → `{ link: { url, expiresAt,
 * fileName } }` ([106], AC4): anyone with a role on the entity gets a short-lived, single-use link to download one report
 * (PDF or CSV) or the inspection bundle (ZIP, no kind), of a snapshot or of the current state. Rate-limited per person or
 * key, before the request is checked.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      const {url, expiresAt, fileName} = await createReportLink(db, workspaceId, id, body, actor);
      return ok({link: {url, expiresAt, fileName}});
    },
    {entity: {id, action: ENTITY_ACTION.read}, isSafeToRepeat: true},
  );
}
