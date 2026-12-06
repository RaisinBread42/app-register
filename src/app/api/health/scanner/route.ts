import {parseClamdAddress} from '@/lib/clamav';
import {API_HEADER, ENV, HTTP_STATUS, NO_STORE} from '@/lib/constants';
import {checkScanner, limitedScannerCheck} from '@/lib/services/scanner-check';

/** Never prerendered at build time or cached: each answer is a check of the running clamd. */
export const dynamic = 'force-dynamic';

const checkAtMostOnceAMinute = limitedScannerCheck(() => checkScanner(parseClamdAddress(process.env[ENV.clamavAddress])));

/**
 * GET /api/health/scanner → `ScannerCheck` ([139], no token needed): streams the EICAR test string to clamd at
 * CLAMAV_ADDRESS and answers with the verdict and clamd's signature version and date. 200 when clamd detected it, 503
 * naming the reason otherwise. It reads nothing from the request. At most one real check a minute for the whole server;
 * a call within that minute gets the last result. Never cached.
 */
export async function GET(): Promise<Response> {
  const check = await checkAtMostOnceAMinute();
  return Response.json(check, {
    status: check.isPassed ? HTTP_STATUS.ok : HTTP_STATUS.serviceUnavailable,
    headers: {[API_HEADER.cacheControl]: NO_STORE},
  });
}
