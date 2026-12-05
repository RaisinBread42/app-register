import {GITHUB_API_URL} from '@/lib/constants';
import {END_OF_LIFE_API} from '@/lib/hosting-catalog';
import type {Fetch} from '../package-sources';
import {fakeRegistry, type FakeRegistry} from './fake-registry';

/**
 * Test-only ([91]): a `fetch` that answers like the npm registry and OSV.dev (`fakeRegistry`), endoflife.date (product →
 * releases) and GitHub's contents API (owner/repo → package.json text, answered only for those listed), and records
 * every URL it was asked for.
 */

export type FakeRelease = {name: string; eolFrom: string | null};

export type FakePublicSources = FakeRegistry & {
  endOfLife?: Record<string, FakeRelease[]>;
  /** `owner/repo` → the text of its root package.json. */
  repositories?: Record<string, string>;
  /** When true, endoflife.date answers 503. */
  isEndOfLifeDown?: boolean;
};

export function fakePublicSources(sources: FakePublicSources): {fetch: Fetch; urls: string[]} {
  const registry = fakeRegistry(sources);
  const urls: string[] = [];
  const fetch: Fetch = async (url, init) => {
    urls.push(url);
    if (url.startsWith(`${END_OF_LIFE_API}/`)) {
      const releases = sources.endOfLife?.[decodeURIComponent(url.slice(END_OF_LIFE_API.length + 1))];
      if (sources.isEndOfLifeDown || !releases) {
        return new Response('unavailable', {status: sources.isEndOfLifeDown ? 503 : 404});
      }
      return Response.json({result: {name: 'product', releases}});
    }
    if (url.startsWith(`${GITHUB_API_URL}/`)) {
      const match = /^\/repos\/([^/]+)\/([^/]+)\/contents\/package\.json$/.exec(url.slice(GITHUB_API_URL.length));
      const text = match ? sources.repositories?.[`${decodeURIComponent(match[1])}/${decodeURIComponent(match[2])}`] : undefined;
      return text === undefined ? Response.json({message: 'Not Found'}, {status: 404}) : new Response(text, {status: 200});
    }
    return registry.fetch(url, init);
  };
  return {fetch, urls};
}
