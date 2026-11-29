import {handle, ok} from '@/lib/api/http';
import {revokeCredential} from '@/lib/services/source-sync';

/** POST /api/settings/source-credentials/:id/revoke → `{ credential }` ([42], Admin only): wipes the secret for good; repositories that used it stop syncing. A repeat changes nothing. */
export function POST(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  return handle(request, async ({db, workspaceId, actor}) => ok({credential: await revokeCredential(db, workspaceId, (await params).id, actor)}), {isAdminOnly: true, isSafeToRepeat: true});
}
