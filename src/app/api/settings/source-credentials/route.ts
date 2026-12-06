import {created, handle, jsonObject, ok} from '@/lib/api/http';
import {RESOURCE_KIND} from '@/lib/constants';
import {hasCredentialsKey} from '@/lib/secret-box';
import {addCredential, linkCodeLinksOnHost, listCredentials, type CredentialView} from '@/lib/services/source-sync';

/** GET /api/settings/source-credentials → `{ credentials, isKeySet }` ([42], Admin only): code-host tokens by label and last four characters, never the token; isKeySet says whether CREDENTIALS_KEY is set. */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok({credentials: await listCredentials(db, workspaceId), isKeySet: hasCredentialsKey()}), {isAdminOnly: true});
}

/**
 * POST /api/settings/source-credentials `{ provider, label, token }` → 201 `{ credential }` ([42][53], Admin only). The token is
 * encrypted before it is stored and never answered again. 400 when CREDENTIALS_KEY is not set. Needs an Idempotency-Key: a
 * repeat answers with the credential it recorded the first time (never the secret). [143] Then every active Code link of
 * the workspace on the token's code host that is not linked yet is linked when a token can read it, without holding the answer.
 */
export function POST(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      const credential = await addCredential(db, workspaceId, jsonObject(body), actor);
      return created({credential}, {kind: RESOURCE_KIND.sourceCredential, id: credential.id});
    },
    {
      isAdminOnly: true,
      afterCommit: async ({db, workspaceId}, result) => {
        void linkCodeLinksOnHost(db, workspaceId, (result.body as {credential: CredentialView}).credential.provider);
      },
    },
  );
}
