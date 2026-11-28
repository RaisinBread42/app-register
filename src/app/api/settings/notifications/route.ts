import {handle, jsonObject, ok} from '@/lib/api/http';
import type {AppDatabase} from '@/lib/db/client';
import {emailProvider} from '@/lib/email';
import {getNotificationSettings, listDeliveries, updateNotificationSettings} from '@/lib/services/notice-alert-send';

async function notifications(db: AppDatabase, workspaceId: string) {
  return {settings: await getNotificationSettings(db, workspaceId), deliveries: await listDeliveries(db, workspaceId), emailProvider: emailProvider()};
}

/**
 * GET /api/settings/notifications → `{ settings, deliveries, emailProvider }` ([35]): who gets deadline alerts, whether
 * they are sent, the latest deliveries, and the email backend (`sink`: recorded only, nothing is delivered).
 */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok(await notifications(db, workspaceId)), {isAdminOnly: true});
}

/**
 * PATCH /api/settings/notifications `{ toOwner, toBackup, extraRecipientIds, isSendingEnabled }` → as GET, with an audit event.
 * Changing the recipients turns sending off until a new dry run; asking to turn it on in the same request is a 400.
 * It sets values, so a repeat is harmless.
 */
export function PATCH(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      await updateNotificationSettings(db, workspaceId, jsonObject(body), actor);
      return ok(await notifications(db, workspaceId));
    },
    {isSafeToRepeat: true, isAdminOnly: true},
  );
}
