import {parseClamdAddress} from '@/lib/clamav';
import {API_HEADER, ENV, HTTP_STATUS, NO_STORE, SCANNER_CHECK_RUNNING_RETRY_SECONDS} from '@/lib/constants';
import {checkScanner, limitedScannerCheck, SCANNER_CHECK_RUNNING} from '@/lib/services/scanner-check';

/** Never prerendered at build time or cached: each answer is a check of the running clamd. */
export const dynamic = 'force-dynamic';

const checkAtMostOnceAMinute = limitedScannerCheck(() => checkScanner(parseClamdAddress(process.env[ENV.clamavAddress])));

/**
 * GET /api/health/scanner → `ScannerCheck` ([139], no token needed): streams the EICAR test string to clamd at
 * CLAMAV_ADDRESS and answers with the verdict, clamd's signature version and date, and how long it waited for clamd and
 * how long the scan took. 200 when clamd detected it, 503 naming the reason otherwise. It reads nothing from the request.
 * At most one real check a minute for the whole server, and only the call that starts it waits for it: any other call
 * answers at once with the last finished result, or, while the first check is still running, 503 with Retry-After.
 * Never cached.
 */
export async function GET(): Promise<Response> {
  const check = await checkAtMostOnceAMinute();
  if (!check) {
    return Response.json(SCANNER_CHECK_RUNNING, {
      status: HTTP_STATUS.serviceUnavailable,
      headers: {[API_HEADER.cacheControl]: NO_STORE, [API_HEADER.retryAfter]: String(SCANNER_CHECK_RUNNING_RETRY_SECONDS)},
    });
  }
  return Response.json(check, {
    status: check.isPassed ? HTTP_STATUS.ok : HTTP_STATUS.serviceUnavailable,
    headers: {[API_HEADER.cacheControl]: NO_STORE},
  });
}
