import {created, handle, jsonObject, ok} from '@/lib/api/http';
import {RESOURCE_KIND} from '@/lib/constants';
import {hasCredentialsKey} from '@/lib/secret-box';
import {connectEntra, getEntraConnection} from '@/lib/services/entra-sync';

/** GET /api/settings/entra → `{ connection, isKeySet }` ([87], Admin only): the Microsoft Entra ID connection and its last read (null when never connected), the secret by its last four characters only. */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok({connection: await getEntraConnection(db, workspaceId), isKeySet: hasCredentialsKey()}), {isAdminOnly: true});
}

/**
 * POST /api/settings/entra `{ tenantId, clientId, clientSecret }` → 201 `{ connection }` ([87], Admin only): connects an
 * app registration (or replaces its credentials). The secret is encrypted before it is stored and never answered again.
 * 400 when CREDENTIALS_KEY is not set. Needs an Idempotency-Key. The first read runs with the daily job or Check now.
 */
export function POST(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      const connection = await connectEntra(db, workspaceId, jsonObject(body), actor);
      return created({connection}, {kind: RESOURCE_KIND.entraConnection, id: connection.id});
    },
    {isAdminOnly: true},
  );
}
