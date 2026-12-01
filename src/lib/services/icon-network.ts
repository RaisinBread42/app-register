import {lookup} from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import {isIP, type LookupFunction} from 'node:net';
import {Readable} from 'node:stream';
import {API_HEADER, HTTP_METHOD, HTTPS_PROTOCOL, ICON_ANSWER_TYPES, MONITORING_USER_AGENT} from '@/lib/constants';

/**
 * [80] The only module that talks to an application's website. Split in two so the caller checks every address
 * before a connection is made: `resolve` names the host's addresses, and `get` connects to exactly the address it is
 * given (never resolving the name again, so a second DNS answer cannot point it somewhere else). Tests pass a fake.
 */
export type IconNetwork = {
  /** Every address the host name resolves to. */
  resolve(host: string, signal: AbortSignal): Promise<string[]>;
  /** One GET of `url`, connected to `address`, following no redirect. */
  get(url: URL, address: string, signal: AbortSignal): Promise<Response>;
};

/** Statuses whose answer has no body; a Response cannot be built with one. */
const NO_BODY_STATUSES: readonly number[] = [204, 205, 304];
const ACCEPT = ['text/html', ...ICON_ANSWER_TYPES, '*/*;q=0.1'].join(', ');

/** Rejects with the signal's reason once it aborts. */
function whenAborted(signal: AbortSignal): Promise<never> {
  const aborted = new Promise<never>((_resolve, reject) => {
    signal.throwIfAborted();
    signal.addEventListener('abort', () => reject(signal.reason), {once: true});
  });
  aborted.catch(() => undefined);
  return aborted;
}

export const nodeIconNetwork: IconNetwork = {
  async resolve(host, signal) {
    // A lookup cannot be cancelled, so it races the time limit: a resolver that never answers cannot hold the save up.
    const answers = await Promise.race([lookup(host, {all: true, verbatim: true}), whenAborted(signal)]);
    return answers.map((answer) => answer.address);
  },

  get(url, address, signal) {
    const family = isIP(address);
    // Connect to the checked address whatever the name resolves to now; TLS still checks the certificate for the name.
    const pinned: LookupFunction = (_host, options, callback) =>
      options.all ? callback(null, [{address, family}]) : callback(null, address, family);
    const client = url.protocol === HTTPS_PROTOCOL ? https : http;
    return new Promise((resolve, reject) => {
      const request = client.request(
        url,
        {method: HTTP_METHOD.get, signal, lookup: pinned, headers: {[API_HEADER.userAgent]: MONITORING_USER_AGENT, [API_HEADER.accept]: ACCEPT}},
        (answer) => {
          const headers = new Headers();
          for (let i = 0; i < answer.rawHeaders.length; i += 2) {
            headers.append(answer.rawHeaders[i], answer.rawHeaders[i + 1]);
          }
          const status = answer.statusCode ?? 0;
          const body = NO_BODY_STATUSES.includes(status) ? null : (Readable.toWeb(answer) as ReadableStream<Uint8Array>);
          resolve(new Response(body, {status, headers}));
        },
      );
      request.on('error', reject);
      request.end();
    });
  },
};
