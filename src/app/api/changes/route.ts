import {handle, ok} from '@/lib/api/http';
import {API_KEY_SCOPE} from '@/lib/constants';
import {listChanges} from '@/lib/services/change-log';

/** GET /api/changes → `{ changes }` ([85]): New this week. Open proposals, then the facts recorded and the notices a deploy resolved. */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok({changes: await listChanges(db, workspaceId)}), {requiredScope: API_KEY_SCOPE.appsRead});
}
