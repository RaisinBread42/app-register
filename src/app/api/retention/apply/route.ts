import {handle, ok} from '@/lib/api/http';
import {applyRetention} from '@/lib/services/personal-data';
import {deleteExpired} from '@/lib/services/stack-checks';

/**
 * POST /api/retention/apply → `{ retention: { before, alertDeliveries, digestDeliveries, stackCheck } }` ([41], Admin
 * only): removes alert and digest deliveries created before the retention period (D10), and the free stack check's
 * expired results and earlier days' rate-limit counts and salts ([91], which belong to no workspace); nothing else.
 * The daily job calls it; safe to repeat.
 */
export function POST(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId}) => ok({retention: {...(await applyRetention(db, workspaceId)), stackCheck: await deleteExpired(db, new Date())}}),
    {isSafeToRepeat: true, isAdminOnly: true},
  );
}
