import {spawnSync} from 'node:child_process';
import {createServer, type AddressInfo, type Server, type Socket} from 'node:net';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {callApi} from '@/lib/api/test/client';
import {
  API_HEADER,
  ENV,
  HTTP_STATUS,
  MS_PER_DAY,
  NO_STORE,
  SCANNER_CHECK_PATH,
  SCANNER_CHECK_RATE_WINDOW_MS,
  SCANNER_CHECK_RUNNING_RETRY_SECONDS,
  SCANNER_CHECK_STATUS,
  SCANNER_SIGNATURES_WATCH_MS,
} from '@/lib/constants';
import {sha256Hex} from '@/lib/hash';
import {checkScanner, eicarTestFile, limitedScannerCheck, reloadOldSignatures, SCANNER_CHECK_RUNNING, watchScannerSignatures, type ScannerCheck} from './scanner-check';

/**
 * [139] The scanner check against a fake clamd on 127.0.0.1, which answers VERSION and INSTREAM as clamd does. The EICAR
 * test string is never written here: the fake keeps what it was sent, and the test compares its SHA-256 with EICAR's
 * published one.
 */

/** The published SHA-256 of the 68-byte EICAR test file (eicar.org). */
const EICAR_SHA256 = '275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f';
const VERSION = 'zVERSION\0';
const INSTREAM = 'zINSTREAM\0';
const RELOAD = 'zRELOAD\0';
const SIGNATURE_VERSION = 27480;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A date as C's ctime() writes it in UTC, as clamd's VERSION answer carries it: `Fri Dec  5 09:24:02 2026`. */
function ctime(date: Date): string {
  const time = date.toISOString().slice(11, 19);
  return `${WEEKDAYS[date.getUTCDay()]} ${MONTHS[date.getUTCMonth()]} ${String(date.getUTCDate()).padStart(2, ' ')} ${time} ${date.getUTCFullYear()}`;
}

/** The file inside an INSTREAM request, once its zero-length end has arrived. */
function instreamFile(data: Buffer): Buffer | null {
  const parts: Buffer[] = [];
  for (let offset = INSTREAM.length; offset + 4 <= data.length; ) {
    const length = data.readUInt32BE(offset);
    offset += 4;
    if (length === 0) return Buffer.concat(parts);
    if (offset + length > data.length) return null;
    parts.push(data.subarray(offset, offset + length));
    offset += length;
  }
  return null;
}

type Fake = {verdict?: string; version?: string; reload?: string; isSilent?: boolean; answerAfterMs?: number; scanAfterMs?: number};

/**
 * A fake clamd: VERSION answers `version` (after `answerAfterMs`), INSTREAM answers `verdict` (after `scanAfterMs`), RELOAD answers `reload`;
 * with `isSilent` it takes the connection and never answers.
 */
async function fakeClamd(
  {verdict = 'stream: Win.Test.EICAR_HDB-1 FOUND', version = `ClamAV 1.4.3/${SIGNATURE_VERSION}/${ctime(new Date())}`, reload = 'RELOADING', isSilent = false, answerAfterMs = 0, scanAfterMs = 0}: Fake,
  port = 0,
) {
  const commands: string[] = [];
  const scanned: Buffer[] = [];
  const sockets: Socket[] = [];
  const server = createServer((socket) => {
    sockets.push(socket);
    let data = Buffer.alloc(0);
    socket.on('data', (chunk: Buffer) => {
      data = Buffer.concat([data, chunk]);
      if (isSilent) return;
      if (data.toString('latin1') === VERSION) {
        commands.push(VERSION);
        setTimeout(() => socket.end(`${version}\0`), answerAfterMs);
        return;
      }
      if (data.toString('latin1') === RELOAD) {
        commands.push(RELOAD);
        socket.end(`${reload}\0`);
        return;
      }
      const file = data.toString('latin1').startsWith(INSTREAM) ? instreamFile(data) : null;
      if (file) {
        commands.push(INSTREAM);
        scanned.push(file);
        setTimeout(() => socket.end(`${verdict}\0`), scanAfterMs);
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  servers.push({server, sockets});
  return {address: {host: '127.0.0.1', port: (server.address() as AddressInfo).port}, commands, scanned};
}

/** A port on 127.0.0.1 that nothing listens on: connecting to it is refused. */
async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const {port} = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

let servers: {server: Server; sockets: Socket[]}[] = [];

describe('[139] the scanner check', () => {
  afterEach(async () => {
    for (const {server, sockets} of servers) {
      sockets.forEach((socket) => socket.destroy());
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    servers = [];
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    // [142] The reload limit and the last signature version are kept on globalThis for the whole server: each test starts afresh.
    delete (globalThis as {scannerReload?: unknown}).scannerReload;
  });

  it('AC2: a scanner that detects EICAR passes, with the verdict and the signature version and date clamd reports; clamd was sent exactly the EICAR test file', async () => {
    const built = new Date(Date.UTC(2026, 11, 5, 9, 24, 2));
    vi.setSystemTime(new Date(built.getTime() + MS_PER_DAY));
    const clamd = await fakeClamd({version: `ClamAV 1.4.3/${SIGNATURE_VERSION}/${ctime(built)}`});
    const check = await checkScanner(clamd.address);
    expect(check).toEqual({
      status: SCANNER_CHECK_STATUS.detected,
      isPassed: true,
      message: 'ClamAV detected the EICAR test string: scanning works.',
      detectedAs: 'Win.Test.EICAR_HDB-1',
      signatures: {version: SIGNATURE_VERSION, date: '2026-12-05T09:24:02.000Z', isStale: false},
      // Timed on the monotonic clock; the edge case below measures them.
      startupWaitMs: expect.any(Number),
      scanMs: expect.any(Number),
      // A day old is not more than 2 days: clamd is not asked to reload.
      isReloadRequested: false,
      checkedAt: new Date(built.getTime() + MS_PER_DAY).toISOString(),
    });
    expect(clamd.commands).toEqual([VERSION, INSTREAM]);
    expect(clamd.scanned.map((file) => sha256Hex(file))).toEqual([EICAR_SHA256]);
  });

  it('AC1: a scanner that answers but does not detect EICAR fails, saying so', async () => {
    const clamd = await fakeClamd({verdict: 'stream: OK'});
    const check = await checkScanner(clamd.address);
    expect(check).toMatchObject({status: SCANNER_CHECK_STATUS.notDetected, isPassed: false, detectedAs: null, signatures: {version: SIGNATURE_VERSION}});
    expect(check.message).toBe('ClamAV answered but did not detect the EICAR test string.');
  });

  it('AC1: a scanner with no signatures loaded fails, saying so, and is never sent the test file', async () => {
    const clamd = await fakeClamd({version: 'ClamAV 1.4.3'});
    const check = await checkScanner(clamd.address);
    expect(check).toMatchObject({status: SCANNER_CHECK_STATUS.noSignatures, isPassed: false, signatures: null});
    expect(clamd.commands).toEqual([VERSION]);
  });

  it('AC1: a scanner that cannot be reached (nothing listening, none set up, or not answering as clamd) fails as unreachable', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const port = await freePort();
    const notClamd = await fakeClamd({version: 'HTTP/1.1 400 Bad Request'});
    const checks = [
      await checkScanner({host: '127.0.0.1', port}, {startupWaitMs: 0}),
      await checkScanner(null),
      await checkScanner(notClamd.address),
    ];
    expect(checks.map(({status, isPassed, signatures}) => ({status, isPassed, signatures}))).toEqual(
      Array(3).fill({status: SCANNER_CHECK_STATUS.unreachable, isPassed: false, signatures: null}),
    );
    // The log names the error code only: a connection error's message carries the address.
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(String(port));
  });

  it('AC1: a scanner that takes the connection but never answers fails as a timeout', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const clamd = await fakeClamd({isSilent: true});
    const check = await checkScanner(clamd.address, {timeoutMs: 200});
    expect(check).toMatchObject({status: SCANNER_CHECK_STATUS.timeout, isPassed: false, message: 'ClamAV took the connection but did not answer in time.'});
  });

  it('AC4: signatures more than 3 days old are reported stale, and the check still passes; 3 days less a minute is not stale', async () => {
    const at = (days: number, minutes: number) => new Date(Date.now() - days * MS_PER_DAY - minutes * 60_000);
    const stale = await checkScanner((await fakeClamd({version: `ClamAV 1.4.3/${SIGNATURE_VERSION}/${ctime(at(3, 1))}`})).address);
    const fresh = await checkScanner((await fakeClamd({version: `ClamAV 1.4.3/${SIGNATURE_VERSION}/${ctime(at(3, -1))}`})).address);
    expect([stale, fresh].map(({isPassed, signatures}) => ({isPassed, isStale: signatures?.isStale}))).toEqual([
      {isPassed: true, isStale: true},
      {isPassed: true, isStale: false},
    ]);
  });

  it('[142] AC3: signatures more than 2 days old: after the scan, clamd is asked to load its database again (RELOAD) and the check says so; 2 days less a minute is not', async () => {
    const at = (minutes: number) => new Date(Date.now() - 2 * MS_PER_DAY - minutes * 60_000);
    const old = await fakeClamd({version: `ClamAV 1.4.7/${SIGNATURE_VERSION}/${ctime(at(1))}`});
    const recent = await fakeClamd({version: `ClamAV 1.4.7/${SIGNATURE_VERSION}/${ctime(at(-1))}`});
    const always = () => true;
    const checks = [await checkScanner(old.address, {isReloadAllowed: always}), await checkScanner(recent.address, {isReloadAllowed: always})];
    expect(checks.map(({isPassed, isReloadRequested}) => ({isPassed, isReloadRequested}))).toEqual([
      {isPassed: true, isReloadRequested: true},
      {isPassed: true, isReloadRequested: false},
    ]);
    expect([old.commands, recent.commands]).toEqual([[VERSION, INSTREAM, RELOAD], [VERSION, INSTREAM]]);
  });

  it('[142] AC3: without a deploy, the server looks at clamd every 5 minutes and reloads signatures more than 2 days old', async () => {
    vi.useFakeTimers({toFake: ['setInterval']});
    const clamd = await fakeClamd({version: `ClamAV 1.4.7/${SIGNATURE_VERSION}/${ctime(new Date(Date.now() - 7 * MS_PER_DAY))}`});
    const timer = watchScannerSignatures(clamd.address);
    expect(timer).not.toBeNull();
    vi.advanceTimersByTime(SCANNER_SIGNATURES_WATCH_MS - 1);
    expect(clamd.commands).toEqual([]);
    vi.advanceTimersByTime(1);
    await vi.waitFor(() => expect(clamd.commands.length).toBeGreaterThanOrEqual(1));
    clearInterval(timer!);
    // One look: VERSION, then RELOAD unless another test used this hour's reload; never a scan.
    expect(clamd.commands[0]).toBe(VERSION);
    expect(clamd.commands).not.toContain(INSTREAM);
    expect(await reloadOldSignatures(clamd.address, {isReloadAllowed: () => true})).toBe(true);
    expect(clamd.commands.at(-1)).toBe(RELOAD);
  });

  it('[142] the watch does nothing without a scanner set up, never throws when clamd is not there, and leaves recent signatures alone', async () => {
    vi.stubEnv(ENV.clamavAddress, '');
    expect(watchScannerSignatures()).toBeNull();
    const gone = {host: '127.0.0.1', port: await freePort()};
    const recent = await fakeClamd({version: `ClamAV 1.4.7/${SIGNATURE_VERSION}/${ctime(new Date(Date.now() - MS_PER_DAY))}`});
    const always = () => true;
    expect([await reloadOldSignatures(gone, {isReloadAllowed: always}), await reloadOldSignatures(recent.address, {isReloadAllowed: always})]).toEqual([false, false]);
    expect(recent.commands).toEqual([VERSION]);
  });

  it('[142] clamd is asked to reload at most once an hour for the whole server, as a reload briefly doubles its memory', async () => {
    // A time no other test has used, so the server-wide count starts afresh.
    const start = Date.UTC(2031, 0, 1);
    const version = (now: number) => `ClamAV 1.4.7/${SIGNATURE_VERSION}/${ctime(new Date(now - 7 * MS_PER_DAY))}`;
    const reloadedAt = async (now: number) => {
      vi.setSystemTime(now);
      const clamd = await fakeClamd({version: version(now)});
      return (await checkScanner(clamd.address)).isReloadRequested;
    };
    const hour = 60 * 60 * 1000;
    expect([await reloadedAt(start), await reloadedAt(start + hour - 1), await reloadedAt(start + hour)]).toEqual([true, false, true]);
  });

  it('[142] review: the route and the watch share the hourly reload limit, even when the server loads this module twice (as the production build does)', async () => {
    // An hour no other test has used, so the server-wide count starts afresh.
    vi.setSystemTime(Date.UTC(2032, 0, 1));
    vi.resetModules();
    const route = await import('./scanner-check');
    vi.resetModules();
    const watch = await import('./scanner-check');
    expect(route).not.toBe(watch);
    const clamd = await fakeClamd({version: `ClamAV 1.4.7/${SIGNATURE_VERSION}/${ctime(new Date(Date.now() - 7 * MS_PER_DAY))}`});
    expect([(await route.checkScanner(clamd.address)).isReloadRequested, await watch.reloadOldSignatures(clamd.address)]).toEqual([true, false]);
    expect(clamd.commands).toEqual([VERSION, INSTREAM, RELOAD, VERSION]);
  });

  it('[142] review: a clamav container that restarts with the image\'s older database is reloaded at once, even within the hour, and only once', async () => {
    const before = await fakeClamd({version: `ClamAV 1.4.7/${SIGNATURE_VERSION + 1}/${ctime(new Date())}`});
    const restarted = await fakeClamd({version: `ClamAV 1.4.7/${SIGNATURE_VERSION}/${ctime(new Date(Date.now() - 7 * MS_PER_DAY))}`});
    const never = () => false;
    const looks = [
      await reloadOldSignatures(before.address, {isReloadAllowed: never}),
      await reloadOldSignatures(restarted.address, {isReloadAllowed: never}),
      await reloadOldSignatures(restarted.address, {isReloadAllowed: never}),
    ];
    expect(looks).toEqual([false, true, false]);
  });

  it('[142] review: a look that sees newer signatures while a check scans does not make the check\'s earlier reading seem a restart', async () => {
    const never = () => false;
    const scanning = await fakeClamd({version: `ClamAV 1.4.7/${SIGNATURE_VERSION}/${ctime(new Date(Date.now() - 7 * MS_PER_DAY))}`, scanAfterMs: 300});
    const reloaded = await fakeClamd({version: `ClamAV 1.4.7/${SIGNATURE_VERSION + 1}/${ctime(new Date())}`});
    const checking = checkScanner(scanning.address, {isReloadAllowed: never});
    await vi.waitFor(() => expect(scanning.commands).toContain(INSTREAM));
    await reloadOldSignatures(reloaded.address, {isReloadAllowed: never});
    expect((await checking).isReloadRequested).toBe(false);
    expect(scanning.commands).toEqual([VERSION, INSTREAM]);
  });

  it('[142] a reload clamd refuses or answers oddly leaves the verdict as it was: the check passes and says no reload was requested', async () => {
    const old = `ClamAV 1.4.7/${SIGNATURE_VERSION}/${ctime(new Date(Date.now() - 7 * MS_PER_DAY))}`;
    const clamd = await fakeClamd({version: old, reload: 'UNKNOWN COMMAND'});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const check = await checkScanner(clamd.address, {isReloadAllowed: () => true});
    expect({status: check.status, isPassed: check.isPassed, isReloadRequested: check.isReloadRequested}).toEqual({
      status: SCANNER_CHECK_STATUS.detected,
      isPassed: true,
      isReloadRequested: false,
    });
    expect(clamd.commands).toEqual([VERSION, INSTREAM, RELOAD]);
  });

  it('edge (AC5): clamd still loading its signatures (refusing connections) is waited for, then scans; the wait and the scan are timed apart', async () => {
    const port = await freePort();
    const started = setTimeout(() => void fakeClamd({}, port), 1500);
    const check = await checkScanner({host: '127.0.0.1', port}, {startupWaitMs: 10_000});
    clearTimeout(started);
    expect(check.status).toBe(SCANNER_CHECK_STATUS.detected);
    expect(check.startupWaitMs).toBeGreaterThanOrEqual(1500);
    expect(check.scanMs).toBeLessThan(1000);
  });

  it('AC2: the rate limit runs before any work: one real check a minute for the whole server; only the call that starts it waits; others answer at once, null while a check runs (never an older result), else the last result', async () => {
    let finish: (check: ScannerCheck) => void = () => {};
    const run = vi.fn(() => new Promise<ScannerCheck>((resolve) => (finish = resolve)));
    const check = limitedScannerCheck(run);
    const atOnce = (call: Promise<ScannerCheck | null>) => Promise.race([call, new Promise((resolve) => setTimeout(() => resolve('waited'), 100))]);
    const first = check(0);
    // While the first check runs, nothing has finished yet: a repeat, and a call a minute on, answer at once with null.
    expect([await atOnce(check(SCANNER_CHECK_RATE_WINDOW_MS / 2)), await atOnce(check(SCANNER_CHECK_RATE_WINDOW_MS + 1))]).toEqual([null, null]);
    const done = {status: SCANNER_CHECK_STATUS.detected} as ScannerCheck;
    finish(done);
    expect(await first).toBe(done);
    expect(await atOnce(check(SCANNER_CHECK_RATE_WINDOW_MS + 2))).toBe(done);
    expect(run).toHaveBeenCalledTimes(1);
    // The window that started with the call made while the first check ran is over: the next call runs a real check.
    const second = check(2 * SCANNER_CHECK_RATE_WINDOW_MS + 1);
    expect(run).toHaveBeenCalledTimes(2);
    // While it runs, a call never gets the older finished result (it could be hours old on a re-run deploy): null.
    expect(await atOnce(check(2 * SCANNER_CHECK_RATE_WINDOW_MS + 2))).toBeNull();
    const again = {status: SCANNER_CHECK_STATUS.unreachable} as ScannerCheck;
    finish(again);
    expect(await second).toBe(again);
  });

  it('AC3: no file in the repository holds the EICAR test string; the one assembled at run time is the real one', () => {
    expect(sha256Hex(eicarTestFile())).toBe(EICAR_SHA256);
    const search = spawnSync('git', ['grep', '--fixed-strings', '--files-with-matches', '-e', eicarTestFile().toString()], {encoding: 'utf8'});
    expect({code: search.status, files: search.stdout}).toEqual({code: 1, files: ''});
  });

  it('security (AC2): GET /api/health/scanner needs no token, reads nothing from the request, answers one real check a minute, and names no address, stack or setting; a call while it runs answers at once', async () => {
    const clamd = await fakeClamd({answerAfterMs: 300});
    vi.stubEnv(ENV.clamavAddress, `${clamd.address.host}:${clamd.address.port}`);
    const starting = callApi('', 'GET', `${SCANNER_CHECK_PATH}?address=198.51.100.7:3310`, {key: null});
    const whileRunning = await callApi('', 'GET', SCANNER_CHECK_PATH, {key: null});
    expect({status: whileRunning.status, body: whileRunning.body, retryAfter: whileRunning.headers.get(API_HEADER.retryAfter)}).toEqual({
      status: HTTP_STATUS.serviceUnavailable,
      body: SCANNER_CHECK_RUNNING,
      retryAfter: String(SCANNER_CHECK_RUNNING_RETRY_SECONDS),
    });
    const asked = await starting;
    const repeated = await callApi('', 'GET', SCANNER_CHECK_PATH, {key: null, headers: {[API_HEADER.forwardedFor]: '203.0.113.9'}});
    expect({status: asked.status, check: asked.body.status, cache: asked.headers.get(API_HEADER.cacheControl)}).toEqual({
      status: HTTP_STATUS.ok,
      check: SCANNER_CHECK_STATUS.detected,
      cache: NO_STORE,
    });
    expect(repeated.body).toEqual(asked.body);
    expect(clamd.commands).toEqual([VERSION, INSTREAM]);
    const answer = JSON.stringify(asked.body);
    for (const revealing of [clamd.address.host, String(clamd.address.port), ENV.clamavAddress, '1.4.3', 'Error']) {
      expect(answer).not.toContain(revealing);
    }
  });
});
