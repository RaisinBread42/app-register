import {ENV} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {createEmailPort, emailProvider} from '@/lib/email';
import {sendDueCalendarReminders} from '@/lib/services/cima-calendar';
import {sendDueIncidentAlerts} from '@/lib/services/cima-incidents';
import {sendDueNoticeAlerts} from '@/lib/services/notice-alert-send';

/**
 * POST /api/notice-alerts/send → `{ send: { isSendingEnabled, queued, sent, failed, interrupted, skipped } }`
 * The daily job's sender ([35]): queues each due checkpoint's deliveries (one per recipient) and sends
 * them. Does nothing while sending is off in Settings › Notifications. Every delivery is recorded and
 * never sent twice, so repeating it is safe (no Idempotency-Key needed).
 * [100] It also emails each CIMA incident alert still due, so one whose email failed is tried again.
 * [102] And it runs the CIMA calendar: `{ calendar: { entities, tasksOpened, tasksClosed, queued, escalated, sent, failed,
 * skipped, interrupted } }`, each reminder once per task, recipient and offset, whatever the notice alerts' setting.
 * [110] The job's operator credential runs it for every workspace: `{ workspaces: [{ workspaceId, isOk, answer }] }`.
 */
export function POST(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId}) => {
      const email = {email: createEmailPort(), from: process.env[ENV.emailFrom] ?? '', appUrl: process.env[ENV.appPublicUrl] || process.env[ENV.appUrl]};
      const send = await sendDueNoticeAlerts(db, workspaceId, {...email, provider: emailProvider()});
      await sendDueIncidentAlerts(db, workspaceId, email);
      const calendar = await sendDueCalendarReminders(db, workspaceId, {...email, provider: emailProvider()});
      return ok({send, calendar});
    },
    {isSafeToRepeat: true, isAdminOnly: true, isDailyJob: true},
  );
}
