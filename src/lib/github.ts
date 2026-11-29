import {DEPENDENCY_IMPORT_MAX_BYTES, GITHUB_API_URL, GITHUB_API_VERSION, HTTP_STATUS, MANIFEST_FILES, SOURCE_TIMEOUT_MS, type ManifestFile} from '@/lib/constants';
import {readTextUpTo} from '@/lib/capped-body';

/**
 * [42] The only calls App Register makes to GitHub, all read-only, with a fine-grained token (D11):
 * 1. GET /repos/{owner}/{repo}: the repository's metadata (default branch, last push, archived).
 * 2. GET /repos/{owner}/{repo}/contents/{file}?ref={default branch}: the raw text of one agreed manifest file at the
 *    repository root (MANIFEST_FILES, in order), and nothing else. A file larger than the import limit is not read.
 * Redirects are not followed (a moved repository is linked again by its new name), every call and its body have a time
 * limit, a classic token with write scopes is refused, and the token never appears in an error.
 */

export type RepositoryRead = {defaultBranch: string; pushedAt: string | null; isArchived: boolean; manifest: {file: ManifestFile; text: string} | null};

/** A failure to read from GitHub, with a message safe to store and show (never the token). */
export class SourceReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SourceReadError';
  }
}

const OWNER_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPOSITORY_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;
const ACCEPT_JSON = 'application/vnd.github+json';
const ACCEPT_RAW = 'application/vnd.github.raw+json';
const USER_AGENT = 'app-register';
const OAUTH_SCOPES_HEADER = 'x-oauth-scopes';

/** Whether an owner and repository name are ones GitHub could have (also keeps them from steering the URL). */
export function isRepositoryName(owner: string, name: string): boolean {
  return OWNER_PATTERN.test(owner) && REPOSITORY_PATTERN.test(name) && name !== '.' && name !== '..';
}

/** One call, and its body read with the same time limit: a body that keeps dripping is cut off too. */
async function call(path: string, token: string, accept: string, send: typeof fetch): Promise<{response: Response; body: () => Promise<string | null>}> {
  const signal = AbortSignal.timeout(SOURCE_TIMEOUT_MS);
  const timedOut = new SourceReadError('GitHub did not answer in time');
  try {
    const response = await send(`${GITHUB_API_URL}${path}`, {
      headers: {authorization: `Bearer ${token}`, accept, 'x-github-api-version': GITHUB_API_VERSION, 'user-agent': USER_AGENT},
      redirect: 'manual',
      signal,
    });
    const body = async () => {
      const read = readTextUpTo(response, DEPENDENCY_IMPORT_MAX_BYTES, signal);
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

function failure(status: number): SourceReadError {
  if (status === HTTP_STATUS.unauthorized) {
    return new SourceReadError('GitHub refused the token: rotate it in Settings › Monitoring sources');
  }
  if (status === HTTP_STATUS.forbidden) {
    return new SourceReadError('GitHub refused the request: the token lacks read access to this repository, or its rate limit is spent');
  }
  if (status === HTTP_STATUS.notFound) {
    return new SourceReadError('Repository not found, or the token cannot read it');
  }
  if (status >= 300 && status < 400) {
    return new SourceReadError('The repository moved: link it again with its new name');
  }
  return new SourceReadError(`GitHub answered ${status}`);
}

function parseJson(text: string | null): unknown {
  try {
    return text === null ? null : JSON.parse(text);
  } catch {
    return null;
  }
}

/** Reads the repository's metadata, then the first agreed manifest file it has. */
export async function readRepository(owner: string, name: string, token: string, send: typeof fetch = fetch): Promise<RepositoryRead> {
  if (!isRepositoryName(owner, name)) {
    throw new SourceReadError('Not a GitHub owner and repository name');
  }
  const base = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  const {response, body} = await call(base, token, ACCEPT_JSON, send);
  if (!response.ok) {
    throw failure(response.status);
  }
  // A classic token lists its OAuth scopes, and every scope can change something: only a scope-less classic token or
  // a fine-grained token (which lists none) keeps the access read-only.
  if ((response.headers.get(OAUTH_SCOPES_HEADER) ?? '').trim() !== '') {
    throw new SourceReadError('This classic token can change repositories: use a fine-grained token with read-only access');
  }
  const repo = parseJson(await body()) as {default_branch?: unknown; pushed_at?: unknown; archived?: unknown} | null;
  if (!repo || typeof repo.default_branch !== 'string' || repo.default_branch === '') {
    throw new SourceReadError('GitHub answered in an unexpected shape');
  }
  const read: RepositoryRead = {
    defaultBranch: repo.default_branch,
    pushedAt: typeof repo.pushed_at === 'string' ? repo.pushed_at : null,
    isArchived: repo.archived === true,
    manifest: null,
  };
  for (const file of MANIFEST_FILES) {
    const answer = await call(`${base}/contents/${file}?ref=${encodeURIComponent(read.defaultBranch)}`, token, ACCEPT_RAW, send);
    if (answer.response.status === HTTP_STATUS.notFound) {
      continue;
    }
    if (!answer.response.ok) {
      throw failure(answer.response.status);
    }
    const text = await answer.body();
    if (text === null) {
      throw new SourceReadError(`${file} is larger than the import limit`);
    }
    read.manifest = {file, text};
    break;
  }
  return read;
}
