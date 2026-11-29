import {handle, jsonObject, noContent, ok} from '@/lib/api/http';
import {API_KEY_SCOPE} from '@/lib/constants';
import {checkAfterWrite} from '@/lib/services/dependency-health';
import {getRepository, linkRepository, syncRepository, unlinkRepository} from '@/lib/services/source-sync';

type Context = {params: Promise<{id: string}>};

/** GET /api/apps/:id/repository → `{ repository }` ([42]): the linked repository and what was last read of it, or null. */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId}) => ok({repository: await getRepository(db, workspaceId, id)}), {requiredScope: API_KEY_SCOPE.appsRead});
}

/**
 * POST /api/apps/:id/repository `{ provider, owner, name, credentialId }` → `{ repository, sync }` ([42], Admin only): links the
 * repository (replacing any earlier link) and syncs it at once; the dependencies it declared are then checked.
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body}) => {
      await linkRepository(db, workspaceId, id, jsonObject(body));
      const sync = await syncRepository(db, workspaceId, id);
      return ok({repository: await getRepository(db, workspaceId, id), sync});
    },
    {isAdminOnly: true, isSafeToRepeat: true, afterCommit: ({db, workspaceId}) => checkAfterWrite(db, workspaceId, id)},
  );
}

/** DELETE /api/apps/:id/repository → 204 ([42], Admin only): unlinks it; the dependencies it brought stay. */
export async function DELETE(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId}) => {
    await unlinkRepository(db, workspaceId, id);
    return noContent();
  }, {isAdminOnly: true});
}
