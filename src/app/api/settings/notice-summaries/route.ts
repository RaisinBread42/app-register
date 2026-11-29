import {handle, jsonObject, ok} from '@/lib/api/http';
import {areNoticeSummariesEnabled, setNoticeSummaries} from '@/lib/services/notice-summary-settings';

/** GET /api/settings/notice-summaries → `{ isEnabled }` ([46]): whether long notices show a generated, extractive summary. */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok({isEnabled: await areNoticeSummariesEnabled(db, workspaceId)}));
}

/**
 * PATCH /api/settings/notice-summaries `{ isEnabled }` → as GET (Admin only). Off by default; a change is an audit event.
 * Choosing what is already set changes nothing, so a repeat is harmless and no Idempotency-Key is needed.
 */
export function PATCH(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => ok({isEnabled: await setNoticeSummaries(db, workspaceId, jsonObject<{isEnabled?: unknown}>(body), actor)}),
    {isSafeToRepeat: true, isAdminOnly: true},
  );
}
