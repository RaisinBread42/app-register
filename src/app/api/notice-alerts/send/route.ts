import {ENV} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {createEmailPort, emailProvider} from '@/lib/email';
import {sendDueIncidentAlerts} from '@/lib/services/cima-incidents';
import {sendDueNoticeAlerts} from '@/lib/services/notice-alert-send';

/**
 * POST /api/notice-alerts/send → `{ send: { isSendingEnabled, queued, sent, failed, interrupted, skipped } }`
 * The daily job's sender ([35]): queues each due checkpoint's deliveries (one per recipient) and sends
 * them. Does nothing while sending is off in Settings › Notifications. Every delivery is recorded and
 * never sent twice, so repeating it is safe (no Idempotency-Key needed).
 * [100] It also emails each CIMA incident alert still due, so one whose email failed is tried again.
 * [110] The job's operator credential runs it for every workspace: `{ workspaces: [{ workspaceId, isOk, answer }] }`.
 */
export function POST(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId}) => {
      const email = {email: createEmailPort(), from: process.env[ENV.emailFrom] ?? '', appUrl: process.env[ENV.appPublicUrl] || process.env[ENV.appUrl]};
      const send = await sendDueNoticeAlerts(db, workspaceId, {...email, provider: emailProvider()});
      await sendDueIncidentAlerts(db, workspaceId, email);
      return ok({send});
    },
    {isSafeToRepeat: true, isAdminOnly: true, isDailyJob: true},
  );
}
