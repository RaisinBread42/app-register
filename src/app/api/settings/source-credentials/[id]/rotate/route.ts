import {handle, jsonObject, ok} from '@/lib/api/http';
import {RESOURCE_KIND} from '@/lib/constants';
import {rotateCredential} from '@/lib/services/source-sync';

/** POST /api/settings/source-credentials/:id/rotate `{ token }` → `{ credential }` ([42][53], Admin only): replaces the token's secret; linked repositories keep using it. Needs an Idempotency-Key. */
export function POST(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      const credential = await rotateCredential(db, workspaceId, (await params).id, jsonObject(body), actor);
      return ok({credential}, {kind: RESOURCE_KIND.sourceCredential, id: credential.id});
    },
    {isAdminOnly: true},
  );
}
