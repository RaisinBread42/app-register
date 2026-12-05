import {handle, ok} from '@/lib/api/http';
import {findApplications} from '@/lib/services/discovery';

/**
 * POST /api/discovery/find → `{ outcomes }` ([84], Admin only, like Check now): reads every connected source and adds
 * what it finds as candidates. Each outcome says what one connection found, or why it could not be read. Safe to repeat:
 * a candidate is proposed once, ever.
 */
export function POST(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok({outcomes: await findApplications(db, workspaceId)}), {isAdminOnly: true, isSafeToRepeat: true});
}
