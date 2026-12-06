import {ENTITY_ACTION, REPORT_DOWNLOAD_PARAM, REPORT_FLAG_ON} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {previewReport} from '@/lib/services/cima-report-snapshots';

/**
 * GET /api/cima/entities/:id/reports/:kind?snapshot=&redacted=true → `{ kind, status, rowCount, report }` ([106], AC4):
 * one report as it will download, to look at first: of the current state, or of a snapshot; redacted when asked. Anyone
 * with a role on the entity, or a tenant admin.
 */
export async function GET(request: Request, {params}: {params: Promise<{id: string; kind: string}>}): Promise<Response> {
  const {id, kind} = await params;
  const query = new URL(request.url).searchParams;
  return handle(
    request,
    async ({db, workspaceId}) =>
      ok(await previewReport(db, workspaceId, id, kind, {snapshotId: query.get(REPORT_DOWNLOAD_PARAM.snapshot), isRedacted: query.get(REPORT_DOWNLOAD_PARAM.redacted) === REPORT_FLAG_ON})),
    {entity: {id, action: ENTITY_ACTION.read}},
  );
}
