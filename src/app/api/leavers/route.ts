import {entityReader, handle, ok} from '@/lib/api/http';
import {ForbiddenError} from '@/lib/services/errors';
import {listLeavers} from '@/lib/services/leavers';

/**
 * GET /api/leavers → `{ leavers }` ([79]): people who left with applications, access or notices still to hand over or
 * remove, and [97] open CIMA arrangements they own on entities the caller may read (names and counts, no emails). Never for an AI agent's session (D23, D24), as the list of people who left.
 */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId, session, scopes}) => {
    if (session?.agentName) {
      throw new ForbiddenError('An AI agent cannot list the people who have left: sign in and look yourself');
    }
    return ok({leavers: await listLeavers(db, workspaceId, entityReader({session, scopes}))});
  });
}
