import {DEPENDENCY_IMPORT_MAX_BYTES, SOURCE_TIMEOUT_MS, type ManifestFile} from '@/lib/constants';
import {readTextUpTo} from '@/lib/capped-body';
import type {Fetch} from '@/lib/services/package-sources';

/**
 * [42][43] What GitHub and Azure DevOps reads share: the result of reading one repository, the error whose message is safe
 * to store and show (never the token), and one time-limited call whose body is read under the same limit.
 */

/** `pushedAt` undefined: the last push could not be read this time, so the one stored before is kept. */
export type RepositoryRead = {defaultBranch: string; pushedAt: string | null | undefined; isArchived: boolean; manifest: {file: ManifestFile; text: string} | null};

/** [84] One repository as a code host lists it: name and description unchecked (outside data), the flags as booleans. */
export type ListedRepository = {name: unknown; description: unknown; isArchived: boolean; isFork: boolean};

/**
 * [84] A code host's list of repositories (at most DISCOVERY_MAX_REPOSITORIES), whether more were left unread, and how
 * many there are in all when the host says (null: GitHub only says that another page follows).
 */
export type RepositoryList = {repositories: ListedRepository[]; isCapped: boolean; total: number | null};

export class SourceReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SourceReadError';
  }
}

export type TimedAnswer = {response: Response; body: () => Promise<string | null>};

/**
 * One GET with SOURCE_TIMEOUT_MS for the answer and its body (a body that keeps dripping is cut off too); redirects are
 * not followed. The body is read up to `maxBytes` (the import limit unless said): null when it is longer.
 */
export function timedGet(url: string, headers: Record<string, string>, send: Fetch, hostName: string, maxBytes = DEPENDENCY_IMPORT_MAX_BYTES): Promise<TimedAnswer> {
  return timedRequest(url, {headers}, send, hostName, maxBytes);
}

/** [86] The same for a POST with a body (Microsoft sign-in, Resource Graph): read-only calls that take their question as a body. */
export async function timedRequest(
  url: string,
  request: {method?: string; headers: Record<string, string>; body?: string},
  send: Fetch,
  hostName: string,
  maxBytes = DEPENDENCY_IMPORT_MAX_BYTES,
  timeoutMs = SOURCE_TIMEOUT_MS,
): Promise<TimedAnswer> {
  const signal = AbortSignal.timeout(timeoutMs);
  const timedOut = new SourceReadError(`${hostName} did not answer in time`);
  try {
    const response = await send(url, {...request, redirect: 'manual', signal});
    const body = async () => {
      const read = readTextUpTo(response, maxBytes, signal);
      // The reader stops when the signal fires; a stream that ignores it is raced against the same limit.
      const limit = new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(timedOut), {once: true}));
      try {
        return await Promise.race([read, limit]);
      } catch {
        throw timedOut;
      }
    };
    return {response, body};
  } catch (error: unknown) {
    throw error instanceof SourceReadError ? error : timedOut;
  }
}

export function parseJson(text: string | null): unknown {
  try {
    return text === null ? null : JSON.parse(text);
  } catch {
    return null;
  }
}
