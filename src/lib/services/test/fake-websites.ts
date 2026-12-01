import {API_HEADER, ICON_TYPE} from '@/lib/constants';
import type {IconNetwork} from '../icon-network';

/** Test-only: websites for the icon fetcher ([80]): a fake DNS and fake answers, recording every address reached. */

export type FakeAnswer = {status?: number; headers?: Record<string, string>; body?: string | Uint8Array};

export type FakeWebsites = {
  /** Host name → the addresses it resolves to. A host not listed does not resolve. */
  dns?: Record<string, string[]>;
  /** Full URL → its answer. A URL not listed answers 404. */
  pages: Record<string, FakeAnswer>;
  /** Hosts whose connection fails (a site that is down). */
  down?: string[];
  /** Hosts that never answer (only the time limit stops the fetch). */
  hanging?: string[];
};

export type ReachedAddress = {url: string; address: string};

export function fakeWebsites(sites: FakeWebsites): {network: IconNetwork; reached: ReachedAddress[]} {
  const reached: ReachedAddress[] = [];
  const network: IconNetwork = {
    async resolve(host) {
      const addresses = sites.dns?.[host];
      if (!addresses) {
        throw new Error(`getaddrinfo ENOTFOUND ${host}`);
      }
      return addresses;
    },
    async get(url, address, signal) {
      reached.push({url: url.href, address});
      if (sites.down?.includes(url.hostname)) {
        throw new Error('connect ECONNREFUSED');
      }
      if (sites.hanging?.includes(url.hostname)) {
        return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
      }
      const answer = sites.pages[url.href];
      if (!answer) {
        return new Response('Not found', {status: 404});
      }
      return new Response(answer.body ?? null, {status: answer.status ?? 200, headers: answer.headers});
    },
  };
  return {network, reached};
}

export const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
export const ICO_BYTES = new Uint8Array([0, 0, 1, 0, 1, 0, 16, 16, 0, 0, 1, 0, 32, 0]);

export const html = (head: string): FakeAnswer => ({headers: {[API_HEADER.contentType]: 'text/html; charset=utf-8'}, body: `<!doctype html><html><head>${head}</head><body>Hi</body></html>`});
export const png = (bytes: Uint8Array = PNG_BYTES): FakeAnswer => ({headers: {[API_HEADER.contentType]: ICON_TYPE.png}, body: bytes});
export const ico = (): FakeAnswer => ({headers: {[API_HEADER.contentType]: ICON_TYPE.ico}, body: ICO_BYTES});
export const redirect = (location: string): FakeAnswer => ({status: 302, headers: {[API_HEADER.location]: location}});
