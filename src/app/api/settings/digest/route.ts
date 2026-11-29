import {handle, jsonObject, ok} from '@/lib/api/http';
import type {AppDatabase} from '@/lib/db/client';
import {getDigestSettings, listDigestDeliveries, updateDigestSettings} from '@/lib/services/digest';

async function digest(db: AppDatabase, workspaceId: string) {
  return {settings: await getDigestSettings(db, workspaceId), deliveries: await listDigestDeliveries(db, workspaceId)};
}

/** GET /api/settings/digest → `{ settings, deliveries }` ([40], Admin only): who gets the weekly digest, whether it is sent, and the latest digests. */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok(await digest(db, workspaceId)), {isAdminOnly: true});
}

/** PATCH /api/settings/digest `{ isSendingEnabled, isSentWhenEmpty, timeZone, recipientIds }` → as GET, with an audit event. It sets values, so a repeat is harmless. */
export function PATCH(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      await updateDigestSettings(db, workspaceId, jsonObject(body), actor);
      return ok(await digest(db, workspaceId));
    },
    {isSafeToRepeat: true, isAdminOnly: true},
  );
}
