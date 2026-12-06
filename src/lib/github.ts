import {
  API_HEADER,
  BRANCH_NAME_PATTERN,
  DEPLOY_ENVIRONMENT_PRODUCTION,
  DISCOVERY_MAX_REPOSITORIES,
  GITHUB_API_URL,
  GITHUB_API_VERSION,
  GITHUB_DEPLOYMENT_STATUS_READS_MAX,
  HTTP_STATUS,
  type ManifestFile,
} from '@/lib/constants';
import {chooseManifest, type ChosenManifest, type LastChanged} from '@/lib/lockfile-choice';
import type {Fetch} from '@/lib/services/package-sources';
import {parseJson, SourceReadError, timedGet, type RepositoryList, type RepositoryRead} from '@/lib/source-read';

/**
 * [42] The only calls App Register makes to GitHub, all read-only, with a fine-grained token (D11):
 * 1. GET /repos/{owner}/{repo}: the repository's metadata (default branch, last push, archived).
 * 2. GET /repos/{owner}/{repo}/contents/{file}?ref={default branch}: the raw text of the agreed manifest files at the
 *    repository root (MANIFEST_FILES, as `chooseManifest` asks for them), and nothing else. A file larger than the
 *    import limit is not read.
 * [132] 2b. GET /repos/{owner}/{repo}/commits?path={lockfile}&sha={default branch}&per_page=1: only when a repository
 *    has several lockfiles and package.json does not say which, the date of the last commit that changed each.
 * [155] 2c. GET /repos/{owner}/{repo}/deployments?per_page=100, then GET …/deployments/{id}/statuses?per_page=1 for at
 *    most GITHUB_DEPLOYMENT_STATUS_READS_MAX production deployments, newest first: the newest successful production
 *    deploy. Then the manifest files of call 2 (and 2b) at that deploy's commit. Who made a deployment is never kept.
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
  read.manifest = await readManifestAt(owner, name, read.defaultBranch, token, send);
  return read;
}

/**
 * The agreed manifest file `chooseManifest` picks at `ref` (a branch, or [155] a commit), or null when there is none.
 * Call it only after `readRepositoryMetadata`, which refuses a token with write scopes.
 */
export async function readManifestAt(owner: string, name: string, ref: string, token: string, send: typeof fetch = fetch): Promise<ChosenManifest | null> {
  const base = repositoryPath(owner, name);
  const at = encodeURIComponent(ref);
  const fetchFile = async (file: ManifestFile) => {
    const answer = await call(`${base}/contents/${file}?ref=${at}`, token, ACCEPT_RAW, send);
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
    const {response, body} = await call(`${base}/commits?path=${file}&sha=${at}&per_page=1`, token, ACCEPT_JSON, send);
    const date = response.ok ? (parseJson(await body()) as {commit?: {committer?: {date?: unknown}}}[] | null)?.[0]?.commit?.committer?.date : undefined;
    return typeof date === 'string' && !Number.isNaN(Date.parse(date)) ? Date.parse(date) : null;
  };
  return chooseManifest(fetchFile, lastChanged);
}

/** [155] A production deploy GitHub recorded: the deployment's id, its full commit, its branch (null when `ref` is none) and when it was made. */
export type ProductionDeployment = {id: number; commit: string; branch: string | null; deployedAt: string};
/**
 * [155] `isReadable` false: the token cannot read Deployments (GitHub answered 403 or 404). [156] `isRateLimited`: GitHub
 * refused for its rate limit, not for the token's access, so nothing was read this time.
 */
export type ProductionDeploymentRead = {isReadable: boolean; isRateLimited: boolean; deployment: ProductionDeployment | null};

const FULL_COMMIT = /^[0-9a-f]{40}$/;
const SUCCESS_STATE = 'success';
const NOT_READABLE: ProductionDeploymentRead = {isReadable: false, isRateLimited: false, deployment: null};
const RATE_LIMITED: ProductionDeploymentRead = {isReadable: false, isRateLimited: true, deployment: null};

type ListedDeployment = {id?: unknown; sha?: unknown; ref?: unknown; environment?: unknown; production_environment?: unknown; created_at?: unknown};

/** [155] Production: GitHub's flag says so, or the environment's name starts with "production" in any case ("Production – letsstay"). */
function isProductionDeployment(listed: ListedDeployment): boolean {
  return listed.production_environment === true || (typeof listed.environment === 'string' && listed.environment.toLowerCase().startsWith(DEPLOY_ENVIRONMENT_PRODUCTION));
}

/** [155] The deployment's fields, checked: a whole positive id, a full commit and a date, or null; a `ref` that is not a branch name is none. */
function validDeployment(listed: ListedDeployment): ProductionDeployment | null {
  const {id, sha, ref, created_at: createdAt} = listed;
  if (!Number.isSafeInteger(id) || (id as number) <= 0 || typeof sha !== 'string' || !FULL_COMMIT.test(sha) || typeof createdAt !== 'string' || Number.isNaN(Date.parse(createdAt))) {
    return null;
  }
  const branch = typeof ref === 'string' && ref !== sha && BRANCH_NAME_PATTERN.test(ref) ? ref : null;
  return {id: id as number, commit: sha, branch, deployedAt: createdAt};
}

/** [156] GitHub refused for its rate limit (403 or 429), not for the token's access: no requests left, or it says when to retry. */
function isRateLimited(response: Response): boolean {
  if (response.status !== HTTP_STATUS.forbidden && response.status !== HTTP_STATUS.tooManyRequests) {
    return false;
  }
  const remaining = response.headers.get(API_HEADER.rateLimitRemaining);
  return (remaining !== null && Number(remaining) === 0) || response.headers.has(API_HEADER.retryAfter);
}

/**
 * [155] A Deployments call's parsed answer, or why it was not read (`refused`): [156] GitHub's rate limit, or the token
 * cannot read Deployments (403, 404).
 */
async function deploymentsAnswer(path: string, token: string, send: typeof fetch): Promise<{refused: ProductionDeploymentRead | null; answer: unknown}> {
  const {response, body} = await call(path, token, ACCEPT_JSON, send);
  if (isRateLimited(response)) {
    return {refused: RATE_LIMITED, answer: null};
  }
  if (response.status === HTTP_STATUS.forbidden || response.status === HTTP_STATUS.notFound) {
    return {refused: NOT_READABLE, answer: null};
  }
  if (!response.ok) {
    throw failure(response.status);
  }
  return {refused: null, answer: parseJson(await body()) ?? []};
}

/**
 * [155] The newest production deployment whose latest status is success (calls 2c), read-only. Only the newest
 * GITHUB_DEPLOYMENT_STATUS_READS_MAX production deployments with valid fields are asked about. Call it only after
 * `readRepositoryMetadata`, which refuses a token with write scopes.
 */
export async function readProductionDeployment(owner: string, name: string, token: string, send: typeof fetch = fetch): Promise<ProductionDeploymentRead> {
  if (!isRepositoryName(owner, name)) {
    throw new SourceReadError('Not a GitHub owner and repository name');
  }
  const base = `${repositoryPath(owner, name)}/deployments`;
  const listed = await deploymentsAnswer(`${base}?per_page=100`, token, send);
  if (listed.refused) {
    return listed.refused;
  }
  const candidates = (Array.isArray(listed.answer) ? (listed.answer as ListedDeployment[]) : [])
    .filter((item) => item !== null && typeof item === 'object' && isProductionDeployment(item))
    .flatMap((item) => validDeployment(item) ?? [])
    .slice(0, GITHUB_DEPLOYMENT_STATUS_READS_MAX);
  for (const deployment of candidates) {
    const statuses = await deploymentsAnswer(`${base}/${deployment.id}/statuses?per_page=1`, token, send);
    if (statuses.refused) {
      return statuses.refused;
    }
    if (Array.isArray(statuses.answer) && (statuses.answer[0] as {state?: unknown} | undefined)?.state === SUCCESS_STATE) {
      return {isReadable: true, isRateLimited: false, deployment};
    }
  }
  return {isReadable: true, isRateLimited: false, deployment: null};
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
