import {handle, ok} from '@/lib/api/http';
import {NotFoundError} from '@/lib/services/errors';
import {syncAzure} from '@/lib/services/azure-sync';

/** POST /api/sources/azure/sync → `{ azure }` ([86], Admin only): reads Azure now. 404 when Azure is not connected. Safe to repeat. */
export function POST(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId}) => {
      const azure = await syncAzure(db, workspaceId);
      if (!azure) {
        throw new NotFoundError('Azure is not connected');
      }
      return ok({azure});
    },
    {isAdminOnly: true, isSafeToRepeat: true},
  );
}
