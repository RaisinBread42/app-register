import {spawn} from 'node:child_process';
import {createServer, type Server} from 'node:http';
import type {AddressInfo} from 'node:net';
import path from 'node:path';
import {afterEach, describe, expect, it} from 'vitest';
import {HTTP_STATUS, SCANNER_CHECK_PATH, SCANNER_CHECK_STATUS, type ScannerCheckStatus} from '@/lib/constants';
import {SCANNER_CHECK_RUNNING, type ScannerCheck} from '@/lib/services/scanner-check';

/**
 * [139] scripts/uat-scanner-check.sh, the Deploy UAT step that proves a real ClamAV scan, against a fake app on
 * 127.0.0.1 that answers the scanner check as the route does. The step itself runs for real on the next UAT deploy.
 */

type Answer = {status: number; body: string};

const SCRIPT = path.resolve(__dirname, '../../scripts/uat-scanner-check.sh');
const SIGNATURES = {version: 27480, date: '2026-12-05T09:24:02.000Z', isStale: false};

function scannerCheck(status: ScannerCheckStatus, found: Partial<ScannerCheck> = {}): ScannerCheck {
  const isPassed = status === SCANNER_CHECK_STATUS.detected;
  return {
    status,
    isPassed,
    message: isPassed ? 'ClamAV detected the EICAR test string: scanning works.' : `The check failed: ${status}.`,
    detectedAs: isPassed ? 'Win.Test.EICAR_HDB-1' : null,
    signatures: isPassed ? SIGNATURES : null,
    startupWaitMs: 42_340,
    scanMs: 180,
    isReloadRequested: false,
    checkedAt: '2026-12-06T13:00:00.000Z',
    ...found,
  };
}

let server: Server | null = null;

const answer = (status: number, check: unknown): Answer => ({status, body: JSON.stringify(check)});

/**
 * Runs the step against a fake app that gives `answers` on the scanner check's path, one per call (the last one
 * repeats), and 404 elsewhere. The step asks again at once instead of after 5 s.
 */
async function runStep(...answers: Answer[]): Promise<{code: number | null; lines: string[]}> {
  let calls = 0;
  server = createServer((request, response) => {
    const isCheck = request.url === SCANNER_CHECK_PATH;
    const {status, body} = answers[Math.min(calls, answers.length - 1)];
    calls += isCheck ? 1 : 0;
    response.writeHead(isCheck ? status : HTTP_STATUS.notFound, {'content-type': 'application/json'});
    response.end(isCheck ? body : '{}');
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const child = spawn('bash', [SCRIPT], {env: {...process.env, url, SCANNER_CHECK_RETRY_SECONDS: '0', NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1'}});
  let output = '';
  child.stdout.on('data', (data: Buffer) => (output += data.toString()));
  child.stderr.on('data', (data: Buffer) => (output += data.toString()));
  const code = await new Promise<number | null>((resolve) => child.on('close', resolve));
  return {code, lines: output.trim().split('\n')};
}

describe('[139] Deploy UAT: prove a real ClamAV scan', () => {
  afterEach(async () => {
    await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
    server = null;
  });

  it('AC1: the deploy passes when ClamAV detected EICAR, logging the verdict, the signature version and date, the wait for the scanner and the scan', async () => {
    const result = await runStep(answer(HTTP_STATUS.ok, scannerCheck(SCANNER_CHECK_STATUS.detected)));
    expect(result).toEqual({
      code: 0,
      lines: [
        'ClamAV detected the EICAR test string: scanning works. Detected as Win.Test.EICAR_HDB-1; signatures version 27480 from 2026-12-05T09:24:02.000Z. Waited 42.3 s for the scanner to start; the scan took 0.2 s.',
      ],
    });
  });

  it('AC1: the deploy fails loudly, naming the reason, when ClamAV is unreachable, times out, has no signatures or does not detect EICAR, or the app answers no scan result', async () => {
    const failed = [SCANNER_CHECK_STATUS.unreachable, SCANNER_CHECK_STATUS.timeout, SCANNER_CHECK_STATUS.noSignatures, SCANNER_CHECK_STATUS.notDetected];
    for (const status of failed) {
      const result = await runStep(answer(HTTP_STATUS.serviceUnavailable, scannerCheck(status)));
      expect(result).toEqual({
        code: 1,
        lines: [`::error::ClamAV did not pass the real-scan check (${status}): The check failed: ${status}. Waited 42.3 s for the scanner to start; the scan took 0.2 s.`],
      });
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    const notACheck = await runStep(answer(HTTP_STATUS.serverError, {error: 'Internal error'}));
    expect(notACheck.code).toBe(1);
    expect(notACheck.lines.at(-1)).toMatch(/^::error::The scanner check at http:\/\/127\.0\.0\.1:\d+\/api\/health\/scanner did not answer with a scan result\.$/);
  });

  it('AC4: signatures more than 3 days old are a warning in the deploy log, not a failure', async () => {
    const stale = scannerCheck(SCANNER_CHECK_STATUS.detected, {signatures: {...SIGNATURES, isStale: true}});
    const result = await runStep(answer(HTTP_STATUS.ok, stale));
    expect(result.code).toBe(0);
    expect(result.lines.at(-1)).toBe(
      '::warning::The signatures ClamAV loaded at start-up (version 27480) are from 2026-12-05T09:24:02.000Z, more than 3 days old. They come with the clamav image, fixed at its upstream build (copied once into the registry): check the clamav container\'s log for "Database correctly reloaded" (freshclam\'s update loaded; run the UAT ClamAV log workflow), or import the image again.',
    );
  });

  it('[142] a check that asked ClamAV to reload its signatures says so in the deploy log, and still passes', async () => {
    const reloading = scannerCheck(SCANNER_CHECK_STATUS.detected, {isReloadRequested: true});
    const result = await runStep(answer(HTTP_STATUS.ok, reloading));
    expect(result.code).toBe(0);
    expect(result.lines.at(-1)).toMatch(
      /^The signatures are more than 2 days old, so ClamAV was asked to load the ones freshclam has fetched since it started\. Ask http:\/\/127\.0\.0\.1:\d+\/api\/health\/scanner again in a few minutes to see them\.$/,
    );
  });

  it('AC5: only a scan over its 15 s budget (in ms) is a warning; a long wait for the scanner to start is logged, not warned', async () => {
    const steps = [
      scannerCheck(SCANNER_CHECK_STATUS.detected, {startupWaitMs: 89_000, scanMs: 15_000}),
      scannerCheck(SCANNER_CHECK_STATUS.detected, {scanMs: 15_001}),
      // A timing the app does not send reads as 0, never as a garbled line.
      {...scannerCheck(SCANNER_CHECK_STATUS.detected), startupWaitMs: undefined, scanMs: undefined},
    ];
    const results = [];
    for (const check of steps) {
      results.push(await runStep(answer(HTTP_STATUS.ok, check)));
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    server = null;
    expect(results.map(({code, lines}) => ({code, warnings: lines.filter((line) => line.startsWith('::warning::'))}))).toEqual([
      {code: 0, warnings: []},
      {code: 0, warnings: ['::warning::The scan took 15001 ms, over its 15000 ms budget.']},
      {code: 0, warnings: []},
    ]);
    expect(results[0].lines[0]).toMatch(/Waited 89 s for the scanner to start; the scan took 15 s\.$/);
    expect(results[2].lines[0]).toMatch(/Waited 0 s for the scanner to start; the scan took 0 s\.$/);
  });

  it('edge: while another call\'s check is still running (503, isRunning), the step asks again, then reports the result', async () => {
    const running = answer(HTTP_STATUS.serviceUnavailable, SCANNER_CHECK_RUNNING);
    const result = await runStep(running, running, answer(HTTP_STATUS.ok, scannerCheck(SCANNER_CHECK_STATUS.detected)));
    expect(result.code).toBe(0);
    expect(result.lines.slice(0, 2)).toEqual(Array(2).fill("Another call's scanner check is running; asking again in 0 s."));
  });
});
