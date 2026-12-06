import {spawn} from 'node:child_process';
import {createServer, type Server} from 'node:http';
import type {AddressInfo} from 'node:net';
import path from 'node:path';
import {afterEach, describe, expect, it} from 'vitest';
import {HTTP_STATUS, SCANNER_CHECK_PATH, SCANNER_CHECK_STATUS, type ScannerCheckStatus} from '@/lib/constants';
import type {ScannerCheck} from '@/lib/services/scanner-check';

/**
 * [139] scripts/uat-scanner-check.sh, the Deploy UAT step that proves a real ClamAV scan, against a fake app on
 * 127.0.0.1 that answers the scanner check as the route does. The step itself runs for real on the next UAT deploy.
 */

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
    checkedAt: '2026-12-06T13:00:00.000Z',
    ...found,
  };
}

let server: Server | null = null;

/** Runs the step against a fake app that answers `status` and `body` on the scanner check's path, and 404 elsewhere. */
async function runStep(status: number, body: string): Promise<{code: number | null; lines: string[]}> {
  server = createServer((request, response) => {
    const isCheck = request.url === SCANNER_CHECK_PATH;
    response.writeHead(isCheck ? status : HTTP_STATUS.notFound, {'content-type': 'application/json'});
    response.end(isCheck ? body : '{}');
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const child = spawn('bash', [SCRIPT], {env: {...process.env, url, NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1'}});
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

  it('AC1: the deploy passes when ClamAV detected EICAR, logging the verdict, the signature version and date, and how long the check took', async () => {
    const result = await runStep(HTTP_STATUS.ok, JSON.stringify(scannerCheck(SCANNER_CHECK_STATUS.detected)));
    expect(result.code).toBe(0);
    expect(result.lines).toEqual([
      expect.stringMatching(
        /^ClamAV detected the EICAR test string: scanning works\. Detected as Win\.Test\.EICAR_HDB-1; signatures version 27480 from 2026-12-05T09:24:02\.000Z\. The check took \d+ s\.$/,
      ),
    ]);
  });

  it('AC1: the deploy fails loudly, naming the reason, when ClamAV is unreachable, times out, has no signatures or does not detect EICAR, or the app answers no scan result', async () => {
    const failed = [SCANNER_CHECK_STATUS.unreachable, SCANNER_CHECK_STATUS.timeout, SCANNER_CHECK_STATUS.noSignatures, SCANNER_CHECK_STATUS.notDetected];
    for (const status of failed) {
      const result = await runStep(HTTP_STATUS.serviceUnavailable, JSON.stringify(scannerCheck(status)));
      expect({code: result.code, lines: result.lines}).toEqual({code: 1, lines: [`::error::ClamAV did not pass the real-scan check (${status}): The check failed: ${status}.`]});
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    const notACheck = await runStep(HTTP_STATUS.serverError, JSON.stringify({error: 'Internal error'}));
    expect(notACheck.code).toBe(1);
    expect(notACheck.lines.at(-1)).toMatch(/^::error::The scanner check at http:\/\/127\.0\.0\.1:\d+\/api\/health\/scanner did not answer with a scan result\.$/);
  });

  it('AC4: signatures more than 3 days old are a warning in the deploy log, not a failure', async () => {
    const stale = scannerCheck(SCANNER_CHECK_STATUS.detected, {signatures: {...SIGNATURES, isStale: true}});
    const result = await runStep(HTTP_STATUS.ok, JSON.stringify(stale));
    expect(result.code).toBe(0);
    expect(result.lines.at(-1)).toBe(
      "::warning::ClamAV's signatures (version 27480) are from 2026-12-05T09:24:02.000Z, more than 3 days old: check that freshclam in the clamav container reaches database.clamav.net.",
    );
  });
});
