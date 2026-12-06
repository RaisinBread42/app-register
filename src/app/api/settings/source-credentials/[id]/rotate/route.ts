import {handle, jsonObject, ok} from '@/lib/api/http';
import {RESOURCE_KIND} from '@/lib/constants';
import {linkCodeLinksOnHost, rotateCredential, type CredentialView} from '@/lib/services/source-sync';

/** POST /api/settings/source-credentials/:id/rotate `{ token }` → `{ credential }` ([42][53], Admin only): replaces the token's secret; linked repositories keep using it. Needs an Idempotency-Key. [143] Then, as when a token is added, the Code links on its code host not linked yet are linked when a token can read them. */
export function POST(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      const credential = await rotateCredential(db, workspaceId, (await params).id, jsonObject(body), actor);
      return ok({credential}, {kind: RESOURCE_KIND.sourceCredential, id: credential.id});
    },
    {
      isAdminOnly: true,
      afterCommit: async ({db, workspaceId}, result) => {
        void linkCodeLinksOnHost(db, workspaceId, (result.body as {credential: CredentialView}).credential.provider);
      },
    },
  );
}
