import {DEPENDENCY_IMPORT_MAX_BYTES, SOURCE_NOT_READ, SOURCE_TIMEOUT_MS} from '@/lib/constants';
import type {ChosenManifest} from '@/lib/lockfile-choice';
import {readTextUpTo} from '@/lib/capped-body';
import type {Fetch} from '@/lib/services/package-sources';

/**
 * [42][43] What GitHub and Azure DevOps reads share: the result of reading one repository, the error whose message is safe
 * to store and show (never the token), and one time-limited call whose body is read under the same limit.
 * [110] And the daily job call's deadline, which no read starts after.
 */

/**
 * `pushedAt` undefined: the last push could not be read this time, so the one stored before is kept. [132] `manifest`
 * is the package file `chooseManifest` picked, with the other lockfiles it found.
 */
export type RepositoryRead = {defaultBranch: string; pushedAt: string | null | undefined; isArchived: boolean; manifest: ChosenManifest | null};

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

/** [110] The daily job call's deadline passed before this call could start: its read stops, and nothing of it is written. */
export class DeadlinePassedError extends Error {
  constructor() {
    super('The daily job call reached its deadline before this read');
    this.name = 'DeadlinePassedError';
  }
}

/** [110] Milliseconds left before `deadline`, never below 0; undefined when there is no deadline. */
export function timeLeft(deadline: Date | undefined): number | undefined {
  return deadline === undefined ? undefined : Math.max(0, deadline.getTime() - Date.now());
}

/**
 * [110] `send` inside a daily job call's deadline: a call that would start after it throws DeadlinePassedError instead,
 * and a call that starts is cut off at it, so its own time limit is capped at the time left.
 */
export function sendBefore(deadline: Date | undefined, send: typeof fetch): typeof fetch {
  if (deadline === undefined) {
    return send;
  }
  return async (input, init) => {
    const left = deadline.getTime() - Date.now();
    if (left <= 0) {
      throw new DeadlinePassedError();
    }
    const cutOff = AbortSignal.timeout(left);
    return send(input, {...init, signal: init?.signal ? AbortSignal.any([init.signal, cutOff]) : cutOff});
  };
}

/** [110] One source's read, or SOURCE_NOT_READ when the deadline stopped it before one of its calls. */
export async function unlessOutOfTime<T>(read: () => Promise<T>): Promise<T | typeof SOURCE_NOT_READ> {
  try {
    return await read();
  } catch (error: unknown) {
    if (error instanceof DeadlinePassedError) {
      return SOURCE_NOT_READ;
    }
    throw error;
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
    throw error instanceof SourceReadError || error instanceof DeadlinePassedError ? error : timedOut;
  }
}

export function parseJson(text: string | null): unknown {
  try {
    return text === null ? null : JSON.parse(text);
  } catch {
    return null;
  }
}
