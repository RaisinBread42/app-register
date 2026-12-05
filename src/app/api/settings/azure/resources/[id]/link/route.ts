import {handle, jsonObject, ok} from '@/lib/api/http';
import {getAzureConnection, linkAzureResource} from '@/lib/services/azure-sync';

type Context = {params: Promise<{id: string}>};

/**
 * POST /api/settings/azure/resources/:id/link `{ appId }` → `{ azure }` ([86], Admin only): links an Azure resource no app
 * is linked to yet to an active app, with an audit event; its open proposals are closed. 409 when it is linked to
 * another app meanwhile. Safe to repeat.
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      await linkAzureResource(db, workspaceId, id, jsonObject(body), actor);
      return ok({azure: await getAzureConnection(db, workspaceId)});
    },
    {isAdminOnly: true, isSafeToRepeat: true},
  );
}
