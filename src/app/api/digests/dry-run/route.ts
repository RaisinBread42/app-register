import {handle, ok} from '@/lib/api/http';
import {dryRunWeeklyDigests} from '@/lib/services/digest';

/** POST /api/digests/dry-run → `{ digest: { week, plan } }` ([40], Admin only): who the next run would send the weekly digest to, and why not to the others. Sends and records nothing. */
export function POST(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok({digest: await dryRunWeeklyDigests(db, workspaceId)}), {isSafeToRepeat: true, isAdminOnly: true});
}
