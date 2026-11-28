import {handle, jsonObject, ok} from '@/lib/api/http';
import type {AppDatabase} from '@/lib/db/client';
import {getNotificationSettings, listDeliveries, updateNotificationSettings} from '@/lib/services/notice-alert-send';

async function notifications(db: AppDatabase, workspaceId: string) {
  return {settings: await getNotificationSettings(db, workspaceId), deliveries: await listDeliveries(db, workspaceId)};
}

/** GET /api/settings/notifications → `{ settings, deliveries }` ([35]): who gets deadline alerts, whether they are sent, and the latest deliveries. */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok(await notifications(db, workspaceId)));
}

/**
 * PATCH /api/settings/notifications `{ toOwner, toBackup, extraRecipientIds, isSendingEnabled }` → as GET.
 * Turning sending on needs a dry run since the recipients last changed. It sets values, so a repeat is harmless.
 */
export function PATCH(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, body}) => {
      await updateNotificationSettings(db, workspaceId, jsonObject(body));
      return ok(await notifications(db, workspaceId));
    },
    {isSafeToRepeat: true},
  );
}
