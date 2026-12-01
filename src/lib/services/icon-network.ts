import {Resolver} from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import {isIP, type LookupFunction} from 'node:net';
import {Readable} from 'node:stream';
import {API_HEADER, HTTP_METHOD, HTTPS_PROTOCOL, ICON_ANSWER_TYPES, ICON_DNS_TIMEOUT_MS, MONITORING_USER_AGENT} from '@/lib/constants';

/**
 * [80] The only module that talks to an application's website. Split in two so the caller checks every address
 * before a connection is made: `resolve` names the host's addresses, and `get` connects to exactly the address it is
 * given (never resolving the name again, so a second DNS answer cannot point it somewhere else). Tests pass a fake.
 */
export type IconNetwork = {
  /** Every address the host name resolves to (A and AAAA). Throws when it resolves to none. */
  resolve(host: string, signal: AbortSignal): Promise<string[]>;
  /** One GET of `url`, connected to `address`, following no redirect. */
  get(url: URL, address: string, signal: AbortSignal): Promise<Response>;
};

const ACCEPT = ['text/html', ...ICON_ANSWER_TYPES, '*/*;q=0.1'].join(', ');
/** Statuses a Response can be built with a body for: an answer (2xx) or a redirect (3xx). */
const FIRST_BODY_STATUS = 200;
const FIRST_ERROR_STATUS = 400;
/** The last status a Response can be built with at all; anything outside 200–599 would throw. */
const LAST_STATUS = 599;
/** Statuses whose answer has no body; a Response cannot be built with one. */
const NO_BODY_STATUSES: readonly number[] = [204, 205, 304];

const ABORT_EVENT = 'abort';
const SETTLED_OK = 'fulfilled';

/** Rejects with the signal's reason once it aborts. Race any slow step against it, so nothing outlives the time limit. */
export function whenAborted(signal: AbortSignal): Promise<never> {
  const aborted = new Promise<never>((_resolve, reject) => {
    signal.throwIfAborted();
    signal.addEventListener(ABORT_EVENT, () => reject(signal.reason), {once: true});
  });
  aborted.catch(() => undefined);
  return aborted;
}

export const nodeIconNetwork: IconNetwork = {
  async resolve(host, signal) {
    // c-ares, not the libuv threadpool (a slow lookup cannot starve the server's file and crypto work), one short try.
    const resolver = new Resolver({timeout: ICON_DNS_TIMEOUT_MS, tries: 1});
    signal.addEventListener(ABORT_EVENT, () => resolver.cancel(), {once: true});
    const answers = await Promise.race([Promise.allSettled([resolver.resolve4(host), resolver.resolve6(host)]), whenAborted(signal)]);
    const addresses = answers.flatMap((answer) => (answer.status === SETTLED_OK ? answer.value : []));
    if (addresses.length === 0) {
      throw new Error('The host name did not resolve');
    }
    return addresses;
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
          try {
            const status = answer.statusCode ?? 0;
            if (status < FIRST_BODY_STATUS || status > LAST_STATUS) {
              throw new Error('The site answered with a status outside 200–599');
            }
            const headers = new Headers();
            for (let i = 0; i < answer.rawHeaders.length; i += 2) {
              headers.append(answer.rawHeaders[i], answer.rawHeaders[i + 1]);
            }
            // An error status is a failure: its body is never read.
            const hasBody = status < FIRST_ERROR_STATUS && !NO_BODY_STATUSES.includes(status);
            if (!hasBody) {
              answer.destroy();
            }
            resolve(new Response(hasBody ? (Readable.toWeb(answer) as ReadableStream<Uint8Array>) : null, {status, headers}));
          } catch (error) {
            answer.destroy();
            reject(error);
          }
        },
      );
      request.on('error', reject);
      request.end();
    });
  },
};
