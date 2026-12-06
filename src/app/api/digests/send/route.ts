import {ENV} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {createEmailPort, emailProvider} from '@/lib/email';
import {sendWeeklyDigests} from '@/lib/services/digest';

/**
 * POST /api/digests/send → `{ digest: { isSendingEnabled, week, sent, skipped, failed, interrupted } }` ([40], Admin only).
 * The daily job's sender: sends each recipient the digest of the last complete week (Monday to Sunday in the digest
 * time zone), once. Does nothing while the digest is off. Every digest is recorded per person and week and never sent
 * twice, so repeating it is safe (no Idempotency-Key needed).
 * [110] The job's operator credential runs it for every workspace: `{ workspaces: [{ workspaceId, isOk, answer }] }`.
 */
export function POST(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId}) => {
      const digest = await sendWeeklyDigests(db, workspaceId, {
        email: createEmailPort(),
        from: process.env[ENV.emailFrom] ?? '',
        appUrl: process.env[ENV.appPublicUrl] || process.env[ENV.appUrl],
        provider: emailProvider(),
      });
      return ok({digest});
    },
    {isSafeToRepeat: true, isAdminOnly: true, isDailyJob: true},
  );
}
