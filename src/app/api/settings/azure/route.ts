import {handle, jsonObject, noContent, ok} from '@/lib/api/http';
import {RESOURCE_KIND} from '@/lib/constants';
import {hasCredentialsKey} from '@/lib/secret-box';
import {connectAzure, disconnectAzure, getAzureConnection, syncAzure} from '@/lib/services/azure-sync';

/** GET /api/settings/azure → `{ azure, isKeySet }` ([86], Admin only): the Azure connection and what its reads found, or null; never the secret. */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok({azure: await getAzureConnection(db, workspaceId), isKeySet: hasCredentialsKey()}), {isAdminOnly: true});
}

/**
 * POST /api/settings/azure `{ tenantId, clientId, clientSecret }` → `{ azure }` ([86], Admin only): connects Azure, or
 * replaces its service principal. The secret is encrypted before it is stored and never answered. Azure is read once
 * the change has committed. Needs an Idempotency-Key.
 */
export function POST(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      await connectAzure(db, workspaceId, jsonObject(body), actor);
      return ok({azure: await getAzureConnection(db, workspaceId)}, {kind: RESOURCE_KIND.azureConnection, id: workspaceId});
    },
    {isAdminOnly: true, afterCommit: ({db, workspaceId}) => syncAzure(db, workspaceId)},
  );
}

/** DELETE /api/settings/azure → 204 ([86], Admin only): disconnects Azure; what was read and linked stays. */
export function DELETE(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, actor}) => {
      await disconnectAzure(db, workspaceId, actor);
      return noContent();
    },
    {isAdminOnly: true},
  );
}
