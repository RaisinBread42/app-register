import {handle, ok} from '@/lib/api/http';
import {syncEntra} from '@/lib/services/entra-sync';

/** POST /api/sources/entra/sync → `{ entra }` ([87], Admin only): reads Microsoft Entra ID now (Check now); null when it is not connected. Safe to repeat. */
export function POST(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok({entra: await syncEntra(db, workspaceId)}), {isAdminOnly: true, isSafeToRepeat: true});
}
