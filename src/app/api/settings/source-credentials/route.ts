import {created, handle, jsonObject, ok} from '@/lib/api/http';
import {hasCredentialsKey} from '@/lib/secret-box';
import {addCredential, listCredentials} from '@/lib/services/source-sync';

/** GET /api/settings/source-credentials → `{ credentials, isKeySet }` ([42], Admin only): code-host tokens by label and last four characters, never the token; isKeySet says whether CREDENTIALS_KEY is set. */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok({credentials: await listCredentials(db, workspaceId), isKeySet: hasCredentialsKey()}), {isAdminOnly: true});
}

/**
 * POST /api/settings/source-credentials `{ provider, label, token }` → 201 `{ credential }` ([42], Admin only). The token is
 * encrypted before it is stored and never answered again. 400 when CREDENTIALS_KEY is not set. No Idempotency-Key: a
 * repeat adds a second token, which can be revoked.
 */
export function POST(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId, body, actor}) => created({credential: await addCredential(db, workspaceId, jsonObject(body), actor)}), {isAdminOnly: true, isSafeToRepeat: true});
}
