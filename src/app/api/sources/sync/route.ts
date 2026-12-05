import {handle, ok} from '@/lib/api/http';
import {syncEntra} from '@/lib/services/entra-sync';
import {syncAllRepositories} from '@/lib/services/source-sync';

/**
 * POST /api/sources/sync → `{ sync: { synced, failed }, entra }` ([42], Admin only): the daily job reads every linked
 * repository, before the health refresh checks what it found. [87] It then reads Microsoft Entra ID (`entra`, null when
 * not connected). Safe to repeat.
 */
export function POST(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok({sync: await syncAllRepositories(db, workspaceId), entra: await syncEntra(db, workspaceId)}), {isAdminOnly: true, isSafeToRepeat: true});
}
