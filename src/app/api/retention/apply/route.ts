import {handle, ok} from '@/lib/api/http';
import {applyRetention} from '@/lib/services/personal-data';

/**
 * POST /api/retention/apply → `{ retention: { before, alertDeliveries, digestDeliveries } }` ([41], Admin only): removes alert
 * and digest deliveries created before the retention period (D10); nothing else. The daily job calls it; safe to repeat.
 */
export function POST(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok({retention: await applyRetention(db, workspaceId)}), {isSafeToRepeat: true, isAdminOnly: true});
}
