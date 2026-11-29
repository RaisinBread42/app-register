import {handle, jsonObject, ok} from '@/lib/api/http';
import {rotateCredential} from '@/lib/services/source-sync';

/** POST /api/settings/source-credentials/:id/rotate `{ token }` → `{ credential }` ([42], Admin only): replaces the token's secret; linked repositories keep using it. */
export function POST(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  return handle(request, async ({db, workspaceId, body, actor}) => ok({credential: await rotateCredential(db, workspaceId, (await params).id, jsonObject(body), actor)}), {isAdminOnly: true, isSafeToRepeat: true});
}
