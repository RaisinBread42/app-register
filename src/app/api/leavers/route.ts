import {handle, ok} from '@/lib/api/http';
import {listLeavers} from '@/lib/services/leavers';

/** GET /api/leavers → `{ leavers }` ([79]): people who left with applications, access or notices still to hand over or remove (names and counts, no emails). */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok({leavers: await listLeavers(db, workspaceId)}));
}
