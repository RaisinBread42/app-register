import {handle, ok} from '@/lib/api/http';
import {syncAzure} from '@/lib/services/azure-sync';
import {syncAllRepositories} from '@/lib/services/source-sync';

/**
 * POST /api/sources/sync → `{ sync: { synced, failed }, azure }` ([42], Admin only): the daily job reads every linked
 * repository, and [86] Azure when it is connected (`azure` is null when it is not), before the health refresh checks
 * what they found. Safe to repeat.
 */
export function POST(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok({sync: await syncAllRepositories(db, workspaceId), azure: await syncAzure(db, workspaceId)}), {isAdminOnly: true, isSafeToRepeat: true});
}
