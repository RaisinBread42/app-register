import {handle, ok} from '@/lib/api/http';
import {RESOURCE_KIND} from '@/lib/constants';
import {disconnectEntra} from '@/lib/services/entra-sync';

/** POST /api/settings/entra/disconnect → `{ connection }` ([87], Admin only): wipes the client secret for good and stops the reads; what was read stays. Needs an Idempotency-Key. */
export function POST(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, actor}) => {
      const connection = await disconnectEntra(db, workspaceId, actor);
      return ok({connection}, {kind: RESOURCE_KIND.entraConnection, id: connection.id});
    },
    {isAdminOnly: true},
  );
}
