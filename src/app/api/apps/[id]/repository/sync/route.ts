import {handle, ok} from '@/lib/api/http';
import {API_KEY_SCOPE} from '@/lib/constants';
import {checkAfterWrite} from '@/lib/services/dependency-health';
import {getRepository, syncRepository} from '@/lib/services/source-sync';

/** POST /api/apps/:id/repository/sync → `{ repository, sync }` ([42]): reads the linked repository now; its dependencies are then checked. Safe to repeat. */
export async function POST(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, session}) => {
      // [59] An AI agent's sync never removes what the manifest leaves out: agents delete nothing.
      const sync = await syncRepository(db, workspaceId, id, fetch, new Date(), {isAddOnly: Boolean(session?.agentName)});
      return ok({repository: await getRepository(db, workspaceId, id), sync});
    },
    {requiredScope: API_KEY_SCOPE.dependenciesWrite, isSafeToRepeat: true, afterCommit: ({db, workspaceId}) => checkAfterWrite(db, workspaceId, id)},
  );
}
