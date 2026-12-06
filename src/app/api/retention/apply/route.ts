import {handle, ok} from '@/lib/api/http';
import {applyRetention} from '@/lib/services/personal-data';
import {deleteExpired} from '@/lib/services/stack-checks';

/**
 * POST /api/retention/apply → `{ retention: { before, alertDeliveries, digestDeliveries, calendarReminders, stackCheck } }`
 * ([41], Admin only): removes alert and digest deliveries created before the retention period (D10), [102] CIMA calendar
 * reminders as old whose task is closed or already escalated, and the free stack check's
 * expired results and earlier days' rate-limit counts and salts ([91], which belong to no workspace); nothing else.
 * The daily job calls it; safe to repeat.
 * [110] The job's operator credential runs it for every workspace: `{ workspaces: [{ workspaceId, isOk, answer }] }`.
 * The stack check's rows belong to no workspace, so the first workspace's answer counts them and the others' count 0.
 */
export function POST(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId}) => ok({retention: {...(await applyRetention(db, workspaceId)), stackCheck: await deleteExpired(db, new Date())}}),
    {isSafeToRepeat: true, isAdminOnly: true, isDailyJob: true},
  );
}
