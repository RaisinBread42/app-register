import {handle, ok} from '@/lib/api/http';
import {syncAzure} from '@/lib/services/azure-sync';
import {syncEntra} from '@/lib/services/entra-sync';
import {listWorkspaceIdsBySourceStaleness, syncAllRepositories} from '@/lib/services/source-sync';
import {sendBefore, unlessOutOfTime} from '@/lib/source-read';

/**
 * POST /api/sources/sync → `{ sync: { synced, failed, notRead }, azure, entra }` ([42], Admin only): the daily job reads
 * every linked repository, and [86] Azure and [87] Microsoft Entra ID when they are connected (`azure` / `entra` are null
 * when not), before the health refresh checks what they found. Safe to repeat.
 * [110] The job's operator credential runs it for every workspace: `{ workspaces: [{ workspaceId, isOk, answer }] }`.
 * No read starts after the call's deadline and one in progress is cut off at it: a repository it stopped counts in
 * `notRead`, and Azure or Entra ID it stopped is `"notRead"`. They keep what they had, so they show as stale. The
 * operator's run then reads that workspace as NotReached, and takes the workspaces least recently read first.
 */
export function POST(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, deadline}) => {
      const send = sendBefore(deadline, fetch);
      return ok({
        sync: await syncAllRepositories(db, workspaceId, send),
        azure: await unlessOutOfTime(() => syncAzure(db, workspaceId, send)),
        entra: await unlessOutOfTime(() => syncEntra(db, workspaceId, send)),
      });
    },
    {isAdminOnly: true, isSafeToRepeat: true, isDailyJob: true, workspaceOrder: listWorkspaceIdsBySourceStaleness},
  );
}
