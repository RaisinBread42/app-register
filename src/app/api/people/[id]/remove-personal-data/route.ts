import {handle, ok} from '@/lib/api/http';
import {removalPreview, removePersonalData} from '@/lib/services/personal-data';

/**
 * GET /api/people/:id/remove-personal-data → `{ approvedReportSnapshots }` ([140], Admin only): before a removal is
 * confirmed, how many approved CIMA inspection report snapshots name the person. Those keep the name as the regulator's
 * record; a count, never the names.
 */
export function GET(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok(await removalPreview(db, workspaceId, (await params).id)), {isAdminOnly: true});
}

/**
 * POST /api/people/:id/remove-personal-data → `{ person, approvedReportSnapshots }` ([41], Admin only): replaces the
 * person's name and email; they then read "Removed person" everywhere, and the audit trail stays as it was. Refused while
 * they own or back up an active application. A repeat changes nothing. [140] `approvedReportSnapshots`: how many
 * approved report snapshots kept their name, as the removal's audit event recorded it.
 */
export function POST(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, actor}) => ok(await removePersonalData(db, workspaceId, (await params).id, actor)),
    {isSafeToRepeat: true, isAdminOnly: true},
  );
}
