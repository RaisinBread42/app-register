import {handle, ok} from '@/lib/api/http';
import {syncAzure} from '@/lib/services/azure-sync';
import {syncEntra} from '@/lib/services/entra-sync';
import {syncAllRepositories} from '@/lib/services/source-sync';

/**
 * POST /api/sources/sync → `{ sync: { synced, failed }, azure, entra }` ([42], Admin only): the daily job reads every
 * linked repository, and [86] Azure and [87] Microsoft Entra ID when they are connected (`azure` / `entra` are null when
 * not), before the health refresh checks what they found. Safe to repeat.
 * [110] The job's operator credential runs it for every workspace: `{ workspaces: [{ workspaceId, isOk, answer }] }`.
 */
export function POST(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId}) => ok({sync: await syncAllRepositories(db, workspaceId), azure: await syncAzure(db, workspaceId), entra: await syncEntra(db, workspaceId)}),
    {isAdminOnly: true, isSafeToRepeat: true, isDailyJob: true},
  );
}
