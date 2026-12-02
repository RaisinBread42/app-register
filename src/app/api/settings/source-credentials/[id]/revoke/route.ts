import {handle, ok} from '@/lib/api/http';
import {RESOURCE_KIND} from '@/lib/constants';
import {revokeCredential} from '@/lib/services/source-sync';

/** POST /api/settings/source-credentials/:id/revoke → `{ credential }` ([42][53], Admin only): wipes the secret for good; repositories that used it stop syncing. Needs an Idempotency-Key; a service-level repeat changes nothing. */
export function POST(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, actor}) => {
      const credential = await revokeCredential(db, workspaceId, (await params).id, actor);
      return ok({credential}, {kind: RESOURCE_KIND.sourceCredential, id: credential.id});
    },
    {isAdminOnly: true},
  );
}
