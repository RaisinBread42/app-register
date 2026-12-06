import {setTimeout as sleep} from 'node:timers/promises';
import {clamdReload, clamdScanner, clamdVersion, ClamdTimeoutError, parseClamdAddress, type ClamdAddress} from '@/lib/clamav';
import {
  CONNECTION_REFUSED,
  ENV,
  MS_PER_DAY,
  SCANNER_CHECK_RATE_LIMIT,
  SCANNER_CHECK_RATE_WINDOW_MS,
  SCANNER_CHECK_RETRY_MS,
  SCANNER_CHECK_STARTUP_WAIT_MS,
  SCANNER_CHECK_STATUS,
  SCANNER_CHECK_TIMEOUT_MS,
  SCANNER_RELOAD_INTERVAL_MS,
  SCANNER_SIGNATURES_RELOAD_DAYS,
  SCANNER_SIGNATURES_STALE_DAYS,
  SCANNER_SIGNATURES_WATCH_MS,
  type ScannerCheckStatus,
} from '@/lib/constants';
import {createRateLimiter, type RateLimiter} from '@/lib/rate-limit';
import {errorCode} from '@/lib/services/errors';

/**
 * [139] The scanner check behind GET /api/health/scanner, which the Deploy UAT workflow calls after every rollout. It asks
 * clamd for its signature version and date (VERSION), then streams the EICAR anti-virus test string to it (INSTREAM),
 * and passes only when clamd has signatures and detects the string. It takes no input, and its answer says nothing about
 * where clamd is or how it is set up.
 */

export type ScannerSignatures = {version: number; date: string; isStale: boolean};

/** One count for the whole server: the limits are on clamd, not on a visitor or a caller. */
const WHOLE_SERVER = 'scanner-check';

/**
 * [142] Reloads are limited for the whole server too: a reload briefly doubles clamd's memory. The limit, and the signature
 * version clamd last reported, live on globalThis: the production build loads this module twice (for the route and for
 * src/instrumentation.ts), and both copies must share them.
 */
type ReloadState = {allowReload: RateLimiter; lastVersion: number};
const shared = globalThis as typeof globalThis & {scannerReload?: ReloadState};
function reloadState(): ReloadState {
  shared.scannerReload ??= {allowReload: createRateLimiter(1, SCANNER_RELOAD_INTERVAL_MS), lastVersion: 0};
  return shared.scannerReload;
}
const isReloadAllowedForServer = () => reloadState().allowReload(WHOLE_SERVER).isAllowed;

/**
 * [142] Notes the signature version clamd just reported: true when it is lower than the one before, so its container
 * restarted with the image's older database. Called as soon as VERSION is read, so a look that runs meanwhile cannot
 * make an older reading seem a restart.
 */
function isRestartNoted(signatures: ScannerSignatures): boolean {
  const state = reloadState();
  const isRestarted = signatures.version < state.lastVersion;
  state.lastVersion = signatures.version;
  return isRestarted;
}

export type ScannerCheck = {
  status: ScannerCheckStatus;
  isPassed: boolean;
  message: string;
  /** The signature clamd named for the EICAR string, when it detected it. */
  detectedAs: string | null;
  /** clamd's signature database version and build date, when it reported them. */
  signatures: ScannerSignatures | null;
  /** How long the check waited for clamd to open its port (it loads its signatures first), in milliseconds. */
  startupWaitMs: number;
  /** How long the scan itself took once clamd took the connection (VERSION, then INSTREAM), in milliseconds. */
  scanMs: number;
  /**
   * [142] The signatures were more than SCANNER_SIGNATURES_RELOAD_DAYS days old, so clamd was asked to load its database
   * again after the scan (it answered RELOADING). Ask again in a few minutes to see what it loaded.
   */
  isReloadRequested: boolean;
  checkedAt: string;
};

/** [139] The answer to a call made while a check is running: ask again in a few seconds. */
export const SCANNER_CHECK_RUNNING = {error: 'A scanner check is running: ask again in a few seconds', isRunning: true} as const;

const MESSAGES: Record<ScannerCheckStatus, string> = {
  [SCANNER_CHECK_STATUS.detected]: 'ClamAV detected the EICAR test string: scanning works.',
  [SCANNER_CHECK_STATUS.notDetected]: 'ClamAV answered but did not detect the EICAR test string.',
  [SCANNER_CHECK_STATUS.noSignatures]: 'ClamAV answered but has no signatures loaded.',
  [SCANNER_CHECK_STATUS.unreachable]: 'ClamAV could not be reached, or did not answer as clamd does.',
  [SCANNER_CHECK_STATUS.timeout]: 'ClamAV took the connection but did not answer in time.',
};

/**
 * The EICAR anti-virus test string (eicar.org): harmless, and detected by every scanner. It is kept in two halves and
 * joined at run time, so no file in the repository holds it and developers' anti-virus leaves the source alone.
 */
const EICAR_HEAD = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$';
const EICAR_TAIL = 'EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

export function eicarTestFile(): Buffer {
  return Buffer.concat([Buffer.from(EICAR_HEAD), Buffer.from(EICAR_TAIL)]);
}

/** `ClamAV 1.4.3/27480/Fri Dec  5 09:24:02 2026`; `ClamAV 1.4.3` alone when clamd has no signature database. */
const VERSION_REPLY = /^ClamAV [^\s/]+(?:\/(\d+)\/(.+))?$/;
/** The date as C's ctime() writes it, in the clamd container's time zone (UTC). */
const CTIME = /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) ([A-Z][a-z]{2}) {1,2}(\d{1,2}) (\d{2}):(\d{2}):(\d{2}) (\d{4})$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function ctimeToDate(text: string): Date | null {
  const match = CTIME.exec(text);
  const month = MONTHS.indexOf(match?.[1] ?? '');
  if (!match || month < 0) {
    return null;
  }
  const [day, hours, minutes, seconds, year] = match.slice(2).map(Number);
  const date = new Date(Date.UTC(year, month, day, hours, minutes, seconds));
  return date.getUTCDate() === day ? date : null;
}

/** clamd's VERSION answer read: its signatures, or null when it has none loaded. Anything else is not clamd's answer. */
function readSignatures(reply: string, now: Date): ScannerSignatures | null {
  const match = VERSION_REPLY.exec(reply);
  if (match && !match[1]) {
    return null;
  }
  const date = match ? ctimeToDate(match[2]) : null;
  if (!match || !date) {
    throw new Error('The malware scanner did not answer VERSION as clamd does');
  }
  const isStale = now.getTime() - date.getTime() > SCANNER_SIGNATURES_STALE_DAYS * MS_PER_DAY;
  return {version: Number(match[1]), date: date.toISOString(), isStale};
}

/**
 * When the check started, and when its latest attempt to reach clamd started, on the monotonic clock (`performance.now()`,
 * which a change of the system time cannot move): the wait for clamd is the time between.
 */
type Clock = {startedAt: number; attemptAt: number};

/**
 * clamd's VERSION answer. While clamd refuses the connection (it opens its port once its signatures are loaded), it is
 * asked again every SCANNER_CHECK_RETRY_MS until `startupWaitMs` has passed.
 */
async function versionOnceListening(address: ClamdAddress, timeoutMs: number, startupWaitMs: number, clock: Clock): Promise<string> {
  for (;;) {
    clock.attemptAt = performance.now();
    try {
      return await clamdVersion(address, timeoutMs);
    } catch (error) {
      if (errorCode(error) !== CONNECTION_REFUSED || clock.attemptAt + SCANNER_CHECK_RETRY_MS - clock.startedAt > startupWaitMs) {
        throw error;
      }
      await sleep(SCANNER_CHECK_RETRY_MS);
    }
  }
}

function answer(status: ScannerCheckStatus, clock: Clock, found: Partial<Pick<ScannerCheck, 'detectedAs' | 'signatures' | 'isReloadRequested'>> = {}): ScannerCheck {
  return {
    status,
    isPassed: status === SCANNER_CHECK_STATUS.detected,
    message: MESSAGES[status],
    detectedAs: found.detectedAs ?? null,
    signatures: found.signatures ?? null,
    startupWaitMs: Math.round(clock.attemptAt - clock.startedAt),
    scanMs: Math.round(performance.now() - clock.attemptAt),
    isReloadRequested: found.isReloadRequested ?? false,
    checkedAt: new Date().toISOString(),
  };
}

export type ScannerCheckOptions = {timeoutMs?: number; startupWaitMs?: number; isReloadAllowed?: () => boolean};

/**
 * [142] When clamd's signatures are more than SCANNER_SIGNATURES_RELOAD_DAYS old, asks it to load its database again, if
 * allowed: true once it answered RELOADING. A failure leaves the check's verdict as it is and is logged by code only.
 * Right after a restart (`isRestarted`) it reloads whatever the hourly limit says, as no reload is running then.
 */
async function reloadIfOld(address: ClamdAddress, signatures: ScannerSignatures, isRestarted: boolean, timeoutMs: number, isReloadAllowed: () => boolean, now: Date): Promise<boolean> {
  const isOld = now.getTime() - new Date(signatures.date).getTime() > SCANNER_SIGNATURES_RELOAD_DAYS * MS_PER_DAY;
  if (!isOld || !(isRestarted || isReloadAllowed())) {
    return false;
  }
  try {
    await clamdReload(address, timeoutMs);
    return true;
  } catch (error) {
    console.error('Scanner reload failed', {code: errorCode(error)});
    return false;
  }
}

/**
 * [142] One look at clamd's signatures (VERSION), reloading them when more than SCANNER_SIGNATURES_RELOAD_DAYS days old,
 * if allowed: true when clamd was asked. It never throws: clamd not answering is left to the next look and to the
 * deploy's scanner check.
 */
export async function reloadOldSignatures(
  address: ClamdAddress,
  {timeoutMs = SCANNER_CHECK_TIMEOUT_MS, isReloadAllowed = isReloadAllowedForServer}: Omit<ScannerCheckOptions, 'startupWaitMs'> = {},
): Promise<boolean> {
  try {
    const signatures = readSignatures(await clamdVersion(address, timeoutMs), new Date());
    return signatures ? await reloadIfOld(address, signatures, isRestartNoted(signatures), timeoutMs, isReloadAllowed, new Date()) : false;
  } catch {
    return false;
  }
}

/**
 * [142] Started once when the server starts (src/instrumentation.ts): with a scanner set up, looks at its signatures every
 * SCANNER_SIGNATURES_WATCH_MS, so a replica or clamav container that restarts without a deploy still loads what freshclam
 * fetched. The timer never keeps the process alive. Null when no scanner is set up.
 */
export function watchScannerSignatures(address = parseClamdAddress(process.env[ENV.clamavAddress])): NodeJS.Timeout | null {
  if (!address) {
    return null;
  }
  const timer = setInterval(() => void reloadOldSignatures(address), SCANNER_SIGNATURES_WATCH_MS);
  timer.unref();
  return timer;
}

/**
 * One real check of clamd at `address` (null: none is set up, which reads as unreachable). It never throws: a failure is
 * an answer, logged by its error code only (a connection error's message names the address).
 */
export async function checkScanner(
  address: ClamdAddress | null,
  {timeoutMs = SCANNER_CHECK_TIMEOUT_MS, startupWaitMs = SCANNER_CHECK_STARTUP_WAIT_MS, isReloadAllowed = isReloadAllowedForServer}: ScannerCheckOptions = {},
): Promise<ScannerCheck> {
  const startedAt = performance.now();
  const clock: Clock = {startedAt, attemptAt: startedAt};
  if (!address) {
    return answer(SCANNER_CHECK_STATUS.unreachable, clock);
  }
  try {
    const signatures = readSignatures(await versionOnceListening(address, timeoutMs, startupWaitMs, clock), new Date());
    if (!signatures) {
      return answer(SCANNER_CHECK_STATUS.noSignatures, clock);
    }
    const isRestarted = isRestartNoted(signatures);
    const verdict = await clamdScanner(address, timeoutMs)(eicarTestFile());
    const scanned = verdict.isClean
      ? answer(SCANNER_CHECK_STATUS.notDetected, clock, {signatures})
      : answer(SCANNER_CHECK_STATUS.detected, clock, {signatures, detectedAs: verdict.signature});
    return {...scanned, isReloadRequested: await reloadIfOld(address, signatures, isRestarted, timeoutMs, isReloadAllowed, new Date())};
  } catch (error) {
    const status = error instanceof ClamdTimeoutError ? SCANNER_CHECK_STATUS.timeout : SCANNER_CHECK_STATUS.unreachable;
    console.error('Scanner check failed', {status, code: errorCode(error)});
    return answer(status, clock);
  }
}

/**
 * [139] `run` at most SCANNER_CHECK_RATE_LIMIT times in each SCANNER_CHECK_RATE_WINDOW_MS, so the public route cannot be
 * used to load clamd. The limit is counted first, before any work. Only the call that starts a check waits for it. Any
 * other call answers at once: null while a check is running (never an older result, which could be hours old when the
 * same process serves a re-run deploy), else the last finished check, from within the window.
 */
export function limitedScannerCheck(run: () => Promise<ScannerCheck>): (now?: number) => Promise<ScannerCheck | null> {
  const allow = createRateLimiter(SCANNER_CHECK_RATE_LIMIT, SCANNER_CHECK_RATE_WINDOW_MS);
  let last: ScannerCheck | null = null;
  let isRunning = false;
  return async (now = Date.now()) => {
    const {isAllowed} = allow(WHOLE_SERVER, now);
    if (isRunning) {
      return null;
    }
    if (!isAllowed) {
      return last;
    }
    isRunning = true;
    try {
      last = await run();
    } finally {
      isRunning = false;
    }
    return last;
  };
}
