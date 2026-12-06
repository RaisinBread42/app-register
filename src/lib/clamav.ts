import {createConnection} from 'node:net';
import {CLAMAV_CHUNK_BYTES, CLAMAV_REPLY_MAX_BYTES, CLAMAV_TIMEOUT_MS, ENV} from '@/lib/constants';

/**
 * [95] C5: the malware scan of an evidence file, by clamd (ClamAV) beside the app, over TCP with its INSTREAM command:
 * `zINSTREAM\0`, then the file in chunks, each after its length as 4 bytes (big-endian), then a zero length. clamd
 * answers `stream: OK` or `stream: <signature> FOUND`. Anything else (an error, a cut connection, no answer in time) is a
 * failed scan: the file stays waiting for its scan, never clean. The only module that talks to clamd. [139] It also asks
 * clamd for its VERSION, for the scanner check.
 */

export type ScanResult = {isClean: true} | {isClean: false; signature: string};
export type Scanner = (bytes: Uint8Array) => Promise<ScanResult>;
export type ClamdAddress = {host: string; port: number};

const INSTREAM = 'zINSTREAM\0';
const VERSION = 'zVERSION\0';
const RELOAD = 'zRELOAD\0';
/** clamd's answer to RELOAD: it loads the database again in the background, serving scans with the old one meanwhile. */
const RELOADING = 'RELOADING';
const CLEAN_REPLY = /^stream: OK$/;
const FOUND_REPLY = /^stream: (.+) FOUND$/;
const LENGTH_BYTES = 4;
const PORT_MAX = 65_535;

/** `host:port` (the host may be a name or an IPv4 address), or null when it is not one. */
export function parseClamdAddress(value: string | undefined): ClamdAddress | null {
  const match = /^([A-Za-z0-9.-]+):(\d{1,5})$/.exec(value?.trim() ?? '');
  const port = Number(match?.[2]);
  return match && port > 0 && port <= PORT_MAX ? {host: match[1], port} : null;
}

/** The file framed as INSTREAM expects it. */
function frames(bytes: Uint8Array): Buffer[] {
  const parts: Buffer[] = [Buffer.from(INSTREAM, 'latin1')];
  for (let start = 0; start < bytes.length; start += CLAMAV_CHUNK_BYTES) {
    const chunk = bytes.subarray(start, start + CLAMAV_CHUNK_BYTES);
    const length = Buffer.alloc(LENGTH_BYTES);
    length.writeUInt32BE(chunk.length);
    parts.push(length, Buffer.from(chunk));
  }
  parts.push(Buffer.alloc(LENGTH_BYTES));
  return parts;
}

/** What clamd answered, read as a verdict; anything but OK or FOUND is an error. */
export function readVerdict(reply: string): ScanResult {
  const text = reply.replace(/\0/g, '').trim();
  if (CLEAN_REPLY.test(text)) {
    return {isClean: true};
  }
  const found = FOUND_REPLY.exec(text);
  if (found) {
    return {isClean: false, signature: found[1]};
  }
  throw new Error('The malware scanner did not give a verdict');
}

/** clamd did not answer within the time limit (it took the connection, so it is there but busy or stuck). */
export class ClamdTimeoutError extends Error {
  constructor() {
    super('The malware scanner did not answer in time');
    this.name = 'ClamdTimeoutError';
  }
}

/** Sends `parts` to clamd at `address` and resolves with its whole answer, once clamd closes the connection. */
function askClamd(address: ClamdAddress, parts: Buffer[], timeoutMs: number): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const socket = createConnection(address);
    const chunks: Buffer[] = [];
    let received = 0;
    const fail = (error: Error) => {
      socket.destroy();
      reject(error);
    };
    socket.setTimeout(timeoutMs, () => fail(new ClamdTimeoutError()));
    socket.on('error', (error) => fail(error));
    socket.on('connect', () => {
      for (const part of parts) {
        socket.write(part);
      }
    });
    socket.on('data', (data: Buffer) => {
      received += data.length;
      if (received > CLAMAV_REPLY_MAX_BYTES) {
        fail(new Error('The malware scanner answered too much'));
        return;
      }
      chunks.push(data);
    });
    socket.on('end', () => {
      resolve(Buffer.concat(chunks).toString('utf8'));
      socket.destroy();
    });
  });
}

/** A scanner that sends each file to clamd at `address`, within `timeoutMs`. */
export function clamdScanner(address: ClamdAddress, timeoutMs = CLAMAV_TIMEOUT_MS): Scanner {
  return async (bytes) => readVerdict(await askClamd(address, frames(bytes), timeoutMs));
}

/**
 * [139] What clamd says about itself (VERSION): `ClamAV <engine>/<signature version>/<signature date>`, or only
 * `ClamAV <engine>` when it has no signature database loaded.
 */
export async function clamdVersion(address: ClamdAddress, timeoutMs = CLAMAV_TIMEOUT_MS): Promise<string> {
  return (await askClamd(address, [Buffer.from(VERSION, 'latin1')], timeoutMs)).replace(/\0/g, '').trim();
}

/** [142] Asks clamd to load its signature database again (RELOAD). It answers RELOADING at once and reloads in the background. */
export async function clamdReload(address: ClamdAddress, timeoutMs = CLAMAV_TIMEOUT_MS): Promise<void> {
  const reply = (await askClamd(address, [Buffer.from(RELOAD, 'latin1')], timeoutMs)).replace(/\0/g, '').trim();
  if (reply !== RELOADING) {
    throw new Error('The malware scanner did not answer RELOAD as clamd does');
  }
}

/** The scanner CLAMAV_ADDRESS points at, or null while none is set up (every upload then waits for its scan). */
export function configuredScanner(): Scanner | null {
  const address = parseClamdAddress(process.env[ENV.clamavAddress]);
  return address ? clamdScanner(address) : null;
}
