import {ENV} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {createEmailPort, emailProvider} from '@/lib/email';
import {sendDueCalendarReminders} from '@/lib/services/cima-calendar';
import {sendDueIncidentAlerts} from '@/lib/services/cima-incidents';
import {deliveryErrorName, sendDueNoticeAlerts} from '@/lib/services/notice-alert-send';

/**
 * POST /api/notice-alerts/send → `{ send: { isSendingEnabled, queued, sent, failed, interrupted, skipped } }`
 * The daily job's sender ([35]): queues each due checkpoint's deliveries (one per recipient) and sends
 * them. Does nothing while sending is off in Settings › Notifications. Every delivery is recorded and
 * never sent twice, so repeating it is safe (no Idempotency-Key needed).
 * [100] It also emails each CIMA incident alert still due, so one whose email failed is tried again.
 * [102] And it runs the CIMA calendar: `{ calendar: { isSendingEnabled, entities, tasksOpened, tasksClosed, queued,
 * escalated, sent, failed, skipped, interrupted, errors, notRead } }`, each reminder once per task, recipient and offset,
 * under the same sending switch. The three parts run independently: one that fails is logged by its name and the
 * error's name, the others still run, and the call then fails with that error so the job shows it.
 * [110] The job's operator credential runs it for every workspace: `{ workspaces: [{ workspaceId, isOk, answer }] }`.
 */
export function POST(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, deadline}) => {
      const email = {email: createEmailPort(), from: process.env[ENV.emailFrom] ?? '', appUrl: process.env[ENV.appPublicUrl] || process.env[ENV.appUrl]};
      const failures: unknown[] = [];
      const part = async <T>(name: string, work: () => Promise<T>): Promise<T | null> => {
        try {
          return await work();
        } catch (error: unknown) {
          console.error('Daily send part failed', {workspaceId, part: name, name: deliveryErrorName(error)});
          failures.push(error);
          return null;
        }
      };
      const send = await part('notice alerts', () => sendDueNoticeAlerts(db, workspaceId, {...email, provider: emailProvider()}));
      await part('incident alerts', () => sendDueIncidentAlerts(db, workspaceId, email));
      const calendar = await part('cima calendar', () => sendDueCalendarReminders(db, workspaceId, {...email, provider: emailProvider(), deadline}));
      if (failures.length > 0) {
        throw failures[0];
      }
      return ok({send, calendar});
    },
    {isSafeToRepeat: true, isAdminOnly: true, isDailyJob: true},
  );
}
