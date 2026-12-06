import {DISCOVERY_MAX_REPOSITORIES, GITHUB_API_URL, GITHUB_API_VERSION, HTTP_STATUS, type ManifestFile} from '@/lib/constants';
import {chooseManifest, type LastChanged} from '@/lib/lockfile-choice';
import type {Fetch} from '@/lib/services/package-sources';
import {parseJson, SourceReadError, timedGet, type RepositoryList, type RepositoryRead} from '@/lib/source-read';

/**
 * [42] The only calls App Register makes to GitHub, all read-only, with a fine-grained token (D11):
 * 1. GET /repos/{owner}/{repo}: the repository's metadata (default branch, last push, archived).
 * 2. GET /repos/{owner}/{repo}/contents/{file}?ref={default branch}: the raw text of the agreed manifest files at the
 *    repository root (MANIFEST_FILES, as `chooseManifest` asks for them), and nothing else. A file larger than the
 *    import limit is not read.
 * [134] 2a. GET …/contents/bun.lockb?ref={default branch}: only whether it is there (its metadata, not its bytes).
 * [132] 2b. GET /repos/{owner}/{repo}/commits?path={lockfile}&sha={default branch}&per_page=1: only when a repository
 *    has several lockfiles and package.json does not say which, the date of the last commit that changed each.
 * [84] And, for a connected organisation, finding its applications:
 * 3. GET /orgs/{org}/repos: its repositories (name, description, archived or disabled, fork), one page of DISCOVERY_MAX_REPOSITORIES.
 * 4. GET /repos/{owner}/{repo}/commits?per_page=1: the latest commit's author email, only to match it to People.
 * Redirects are not followed (a moved repository is read once its Code link has the new address), every call and its body have a time
 * limit, a classic token with write scopes is refused, and the token never appears in an error.
 */

export {SourceReadError, type RepositoryRead} from '@/lib/source-read';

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

const call = (path: string, token: string, accept: string, send: typeof fetch) =>
  timedGet(`${GITHUB_API_URL}${path}`, {authorization: `Bearer ${token}`, accept, 'x-github-api-version': GITHUB_API_VERSION, 'user-agent': USER_AGENT}, send, 'GitHub');

function failure(status: number): SourceReadError {
  if (status === HTTP_STATUS.unauthorized) {
    return new SourceReadError('GitHub refused the token: rotate it in Settings › Sources and syncing');
  }
  if (status === HTTP_STATUS.forbidden) {
    return new SourceReadError('GitHub refused the request: the token lacks read access to this repository, or its rate limit is spent');
  }
  if (status === HTTP_STATUS.notFound) {
    return new SourceReadError('Repository not found, or the token cannot read it');
  }
  if (status >= 300 && status < 400) {
    return new SourceReadError('The repository moved: put its new address in the Code link');
  }
  return new SourceReadError(`GitHub answered ${status}`);
}

const repositoryPath = (owner: string, name: string) => `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;

/** [143] The repository's metadata only (call 1): whether the token can read the repository at all, read-only. */
export async function readRepositoryMetadata(owner: string, name: string, token: string, send: typeof fetch = fetch): Promise<RepositoryRead> {
  if (!isRepositoryName(owner, name)) {
    throw new SourceReadError('Not a GitHub owner and repository name');
  }
  const {response, body} = await call(repositoryPath(owner, name), token, ACCEPT_JSON, send);
  if (!response.ok) {
    throw failure(response.status);
  }
  // Only a scope-less classic token or a fine-grained token (which lists none) keeps the access read-only.
  assertReadOnly(response);
  const repo = parseJson(await body()) as {default_branch?: unknown; pushed_at?: unknown; archived?: unknown} | null;
  if (!repo || typeof repo.default_branch !== 'string' || repo.default_branch === '') {
    throw new SourceReadError('GitHub answered in an unexpected shape');
  }
  return {
    defaultBranch: repo.default_branch,
    pushedAt: typeof repo.pushed_at === 'string' ? repo.pushed_at : null,
    isArchived: repo.archived === true,
    manifest: null,
  };
}

/** Reads the repository's metadata, then the first agreed manifest file it has. */
export async function readRepository(owner: string, name: string, token: string, send: typeof fetch = fetch): Promise<RepositoryRead> {
  const read = await readRepositoryMetadata(owner, name, token, send);
  const base = repositoryPath(owner, name);
  const branch = encodeURIComponent(read.defaultBranch);
  const fetchFile = async (file: ManifestFile) => {
    const answer = await call(`${base}/contents/${file}?ref=${branch}`, token, ACCEPT_RAW, send);
    if (answer.response.status === HTTP_STATUS.notFound) {
      return null;
    }
    if (!answer.response.ok) {
      throw failure(answer.response.status);
    }
    const text = await answer.body();
    if (text === null) {
      throw new SourceReadError(`${file} is larger than the import limit`);
    }
    return text;
  };
  const lastChanged: LastChanged = async (file) => {
    const {response, body} = await call(`${base}/commits?path=${file}&sha=${branch}&per_page=1`, token, ACCEPT_JSON, send);
    const date = response.ok ? (parseJson(await body()) as {commit?: {committer?: {date?: unknown}}}[] | null)?.[0]?.commit?.committer?.date : undefined;
    return typeof date === 'string' && !Number.isNaN(Date.parse(date)) ? Date.parse(date) : null;
  };
  // [134] Whether a file is there, by its metadata (a bun.lockb is binary and never read).
  const hasFile = async (file: string) => {
    const {response} = await call(`${base}/contents/${file}?ref=${branch}`, token, ACCEPT_JSON, send);
    if (response.status === HTTP_STATUS.notFound) {
      return false;
    }
    if (!response.ok) {
      throw failure(response.status);
    }
    return true;
  };
  read.manifest = await chooseManifest(fetchFile, lastChanged, hasFile);
  return read;
}

/** [84] Whether a name is one a GitHub organisation could have. */
export function isOrganizationName(organization: string): boolean {
  return OWNER_PATTERN.test(organization);
}

/** A classic token lists its OAuth scopes, and every scope can change something: only a read-only token is used. */
function assertReadOnly(response: Response): void {
  if ((response.headers.get(OAUTH_SCOPES_HEADER) ?? '').trim() !== '') {
    throw new SourceReadError('This classic token can change repositories: use a fine-grained token with read-only access');
  }
}

/** [84] The organisation's repositories, as GitHub lists them (the values are checked by the caller before they are kept). */
export async function listOrganizationRepositories(organization: string, token: string, send: typeof fetch = fetch): Promise<RepositoryList> {
  if (!isOrganizationName(organization)) {
    throw new SourceReadError('Not a GitHub organisation name');
  }
  const {response, body} = await call(`/orgs/${encodeURIComponent(organization)}/repos?per_page=${DISCOVERY_MAX_REPOSITORIES}&type=all&sort=full_name`, token, ACCEPT_JSON, send);
  if (!response.ok) {
    throw response.status === HTTP_STATUS.notFound ? new SourceReadError('Organisation not found, or the token cannot read it') : failure(response.status);
  }
  assertReadOnly(response);
  const listed = parseJson(await body());
  if (!Array.isArray(listed)) {
    throw new SourceReadError('GitHub answered in an unexpected shape');
  }
  const repositories = listed.slice(0, DISCOVERY_MAX_REPOSITORIES).map((repo: {name?: unknown; description?: unknown; archived?: unknown; disabled?: unknown; fork?: unknown}) => ({
    name: repo?.name,
    description: repo?.description,
    // A repository GitHub has disabled is left out as an archived one is.
    isArchived: repo?.archived === true || repo?.disabled === true,
    isFork: repo?.fork === true,
  }));
  // GitHub says only that another page follows (a `rel="next"` Link), not how many there are.
  const isCapped = listed.length > DISCOVERY_MAX_REPOSITORIES || /rel="next"/.test(response.headers.get('link') ?? '');
  return {repositories, isCapped, total: null};
}

/** [84] The email of the latest commit's author on the default branch, or null when it names none (an empty repository). */
export async function latestCommitEmail(owner: string, name: string, token: string, send: typeof fetch = fetch): Promise<string | null> {
  if (!isRepositoryName(owner, name)) {
    throw new SourceReadError('Not a GitHub owner and repository name');
  }
  const {response, body} = await call(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/commits?per_page=1`, token, ACCEPT_JSON, send);
  // GitHub answers 409 for a repository with no commits yet.
  if (response.status === HTTP_STATUS.conflict) {
    return null;
  }
  if (!response.ok) {
    throw failure(response.status);
  }
  const email = (parseJson(await body()) as {commit?: {author?: {email?: unknown}}}[] | null)?.[0]?.commit?.author?.email;
  return typeof email === 'string' ? email : null;
}

const PACKAGE_JSON = 'package.json';

/**
 * [91] The free stack check's one GitHub call, with no token: GET /repos/{owner}/{repo}/contents/package.json, the raw
 * text of the root package.json on the default branch. Without a token GitHub only answers for a public repository.
 * Only api.github.com is called, at a path built from a checked owner and name: the URL a visitor typed is never fetched.
 * Redirects are not followed, the call and its body have a time limit, and a file over `maxBytes` is not read to the end.
 */
export async function readPublicPackageJson(owner: string, name: string, maxBytes: number, send: Fetch = fetch): Promise<string> {
  if (!isRepositoryName(owner, name)) {
    throw new SourceReadError('Not a GitHub owner and repository name');
  }
  const path = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/contents/${PACKAGE_JSON}`;
  const headers = {accept: ACCEPT_RAW, 'x-github-api-version': GITHUB_API_VERSION, 'user-agent': USER_AGENT};
  const {response, body} = await timedGet(`${GITHUB_API_URL}${path}`, headers, send, 'GitHub', maxBytes);
  if (response.status === HTTP_STATUS.notFound) {
    throw new SourceReadError('No package.json at the root of this repository, or the repository is private: paste its package.json instead');
  }
  if (response.status === HTTP_STATUS.forbidden || response.status === HTTP_STATUS.tooManyRequests) {
    throw new SourceReadError("GitHub's limit for reading without an account is spent for now: paste the package.json instead");
  }
  if (!response.ok) {
    throw failure(response.status);
  }
  const text = await body();
  if (text === null) {
    throw new SourceReadError('This package.json is larger than the free check reads');
  }
  return text;
}
