import {handle, ok} from '@/lib/api/http';
import {dryRunNoticeAlerts} from '@/lib/services/notice-alert-send';

/**
 * POST /api/notice-alerts/dry-run → `{ plan: PlannedEmail[] }` ([35]): what the next send would email,
 * to whom, sending nothing. Recorded, because sending can only be turned on after one. Safe to repeat.
 */
export function POST(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId, actor}) => ok({plan: await dryRunNoticeAlerts(db, workspaceId, undefined, actor)}), {isSafeToRepeat: true, isAdminOnly: true});
}
