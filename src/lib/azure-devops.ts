import {AZURE_DEVOPS_API_VERSION, AZURE_DEVOPS_URL, DISCOVERY_MAX_REPOSITORIES, HTTP_STATUS, type ManifestFile} from '@/lib/constants';
import {chooseManifest, type LastChanged} from '@/lib/lockfile-choice';
import {parseJson, SourceReadError, timedGet, type ListedRepository, type RepositoryList, type RepositoryRead} from '@/lib/source-read';

/**
 * [43] The only calls App Register makes to Azure DevOps Repos, all read-only, with a personal access token limited to
 * Code (Read) (D11):
 * 1. GET {org}/{project}/_apis/git/repositories/{repo}: the repository's metadata (default branch, whether it is disabled).
 * 2. GET …/repositories/{repo}/pushes?$top=1: when it was last pushed to (the answer names who pushed; only the date is kept).
 * 3. GET …/repositories/{repo}/items?path=/{file} on the default branch: the raw text of the agreed manifest files at the
 *    repository root (MANIFEST_FILES, as `chooseManifest` asks for them), and nothing else. A file larger than the
 *    import limit is not read.
 * [134] 3a. GET …/items?path=/bun.lockb (metadata): only whether it is there; its bytes are never read.
 * [132] 3b. GET …/repositories/{repo}/commits?searchCriteria.itemPath=/{lockfile}&$top=1 on the default branch: only when
 *    a repository has several lockfiles and package.json does not say which, the date of the last commit that changed each.
 * [84] And, for a connected project, finding its applications:
 * 4. GET {org}/{project}/_apis/git/repositories: its repositories (name, disabled, fork).
 * 5. GET …/repositories/{repo}/pushes?$top=1: who pushed last (their sign-in name), only to match it to People.
 * Redirects are not followed (Azure DevOps answers a refused token with a sign-in page or a redirect), every call and its
 * body have a time limit, and the token never appears in an error.
 */

const ORGANIZATION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9-]{0,49}$/;
/**
 * Project and repository names as Azure DevOps allows them (its naming restrictions): any letters (accents too), digits
 * and most punctuation such as & % ( ), but no control characters, none of \ / : * ? " ' < > ; # $ { } , + = [ ] |, and no
 * leading or trailing space or period. A project name also cannot start with an underscore. Encoded in every URL.
 */
const NAME_PATTERN = /^(?![ .])(?!.*[ .]$)[^\u0000-\u001f\u007f\\/:*?"'<>;#$\{\},+=\[\]|]{1,64}$/u;
const PROJECT_PATTERN = /^(?!_)/;
const HOST_NAME = 'Azure DevOps';
const BRANCH_PREFIX = 'refs/heads/';
/** Azure DevOps answers a token it does not accept with 203 and its sign-in page. */
const NON_AUTHORITATIVE = 203;

/** Whether an organization, project and repository name are ones Azure DevOps could have (also keeps them from steering the URL). */
export function isAzureRepositoryName(organization: string, project: string, name: string): boolean {
  return ORGANIZATION_PATTERN.test(organization) && NAME_PATTERN.test(project) && PROJECT_PATTERN.test(project) && NAME_PATTERN.test(name);
}

/** [84] Whether an organization and project are names Azure DevOps could have. */
export function isAzureProjectName(organization: string, project: string): boolean {
  return ORGANIZATION_PATTERN.test(organization) && NAME_PATTERN.test(project) && PROJECT_PATTERN.test(project);
}

const headersFor = (token: string) => ({authorization: `Basic ${Buffer.from(`:${token}`).toString('base64')}`, accept: 'application/json'});
const projectUrl = (organization: string, project: string) => `${AZURE_DEVOPS_URL}/${encodeURIComponent(organization)}/${encodeURIComponent(project)}/_apis/git/repositories`;

function failure(status: number): SourceReadError {
  if (status === HTTP_STATUS.unauthorized || status === NON_AUTHORITATIVE || (status >= 300 && status < 400)) {
    return new SourceReadError('Azure DevOps refused the token: rotate it in Settings › Sources and syncing');
  }
  if (status === HTTP_STATUS.forbidden) {
    return new SourceReadError('Azure DevOps refused the request: the token lacks Code (Read) access to this repository');
  }
  if (status === HTTP_STATUS.notFound) {
    return new SourceReadError('Repository not found, or the token cannot read it');
  }
  return new SourceReadError(`Azure DevOps answered ${status}`);
}

const repositoryUrl = (organization: string, project: string, name: string) => `${projectUrl(organization, project)}/${encodeURIComponent(name)}`;
const version = `api-version=${AZURE_DEVOPS_API_VERSION}`;

/** [143] The repository's metadata only (call 1): whether the token can read the repository at all; its default branch, and whether it is disabled. */
export async function readAzureRepositoryMetadata(organization: string, project: string, name: string, token: string, send: typeof fetch = fetch): Promise<{branch: string; isDisabled: boolean}> {
  if (!isAzureRepositoryName(organization, project, name)) {
    throw new SourceReadError('Not an Azure DevOps organization, project and repository name');
  }
  const meta = await timedGet(`${repositoryUrl(organization, project, name)}?${version}`, headersFor(token), send, HOST_NAME);
  if (meta.response.status !== HTTP_STATUS.ok) {
    throw failure(meta.response.status);
  }
  const repo = parseJson(await meta.body()) as {defaultBranch?: unknown; isDisabled?: unknown} | null;
  const branch = typeof repo?.defaultBranch === 'string' && repo.defaultBranch.startsWith(BRANCH_PREFIX) ? repo.defaultBranch.slice(BRANCH_PREFIX.length) : '';
  if (!repo || branch === '') {
    throw new SourceReadError('The repository has no default branch yet, or Azure DevOps answered in an unexpected shape');
  }
  return {branch, isDisabled: repo.isDisabled === true};
}

export async function readAzureRepository(organization: string, project: string, name: string, token: string, send: typeof fetch = fetch): Promise<RepositoryRead> {
  const {branch, isDisabled} = await readAzureRepositoryMetadata(organization, project, name, token, send);
  const headers = headersFor(token);
  const repoUrl = repositoryUrl(organization, project, name);
  // A disabled repository can no longer be read: say so (shown as archived) and keep what was read of it before.
  if (isDisabled) {
    return {defaultBranch: branch, pushedAt: undefined, isArchived: true, manifest: null};
  }
  const pushes = await timedGet(`${repoUrl}/pushes?$top=1&${version}`, headers, send, HOST_NAME);
  if (pushes.response.status !== HTTP_STATUS.ok) {
    throw failure(pushes.response.status);
  }
  // The answer names who pushed; only the date is kept.
  const pushedAt = (parseJson(await pushes.body()) as {value?: {date?: unknown}[]} | null)?.value?.[0]?.date;
  const read: RepositoryRead = {defaultBranch: branch, pushedAt: typeof pushedAt === 'string' ? pushedAt : null, isArchived: false, manifest: null};
  const fetchFile = async (file: ManifestFile) => {
    const query = new URLSearchParams({path: `/${file}`, 'versionDescriptor.versionType': 'branch', 'versionDescriptor.version': branch, $format: 'octetStream', 'api-version': AZURE_DEVOPS_API_VERSION});
    const answer = await timedGet(`${repoUrl}/items?${query}`, headers, send, HOST_NAME);
    if (answer.response.status === HTTP_STATUS.notFound) {
      return null;
    }
    if (answer.response.status !== HTTP_STATUS.ok) {
      throw failure(answer.response.status);
    }
    const text = await answer.body();
    if (text === null) {
      throw new SourceReadError(`${file} is larger than the import limit`);
    }
    return text;
  };
  const lastChanged: LastChanged = async (file) => {
    const query = new URLSearchParams({'searchCriteria.itemPath': `/${file}`, 'searchCriteria.itemVersion.version': branch, $top: '1', 'api-version': AZURE_DEVOPS_API_VERSION});
    const {response, body} = await timedGet(`${repoUrl}/commits?${query}`, headers, send, HOST_NAME);
    const date = response.status === HTTP_STATUS.ok ? (parseJson(await body()) as {value?: {committer?: {date?: unknown}}[]} | null)?.value?.[0]?.committer?.date : undefined;
    return typeof date === 'string' && !Number.isNaN(Date.parse(date)) ? Date.parse(date) : null;
  };
  // [134] Whether a file is there, by its metadata (a bun.lockb is binary and never read).
  const hasFile = async (file: string) => {
    const query = new URLSearchParams({path: `/${file}`, 'versionDescriptor.versionType': 'branch', 'versionDescriptor.version': branch, 'api-version': AZURE_DEVOPS_API_VERSION});
    const {response} = await timedGet(`${repoUrl}/items?${query}`, headers, send, HOST_NAME);
    if (response.status === HTTP_STATUS.notFound) {
      return false;
    }
    if (response.status !== HTTP_STATUS.ok) {
      throw failure(response.status);
    }
    return true;
  };
  read.manifest = await chooseManifest(fetchFile, lastChanged, hasFile);
  return read;
}

/** [84] The project's repositories, as Azure DevOps lists them (the values are checked by the caller before they are kept). */
export async function listAzureRepositories(organization: string, project: string, token: string, send: typeof fetch = fetch): Promise<RepositoryList> {
  if (!isAzureProjectName(organization, project)) {
    throw new SourceReadError('Not an Azure DevOps organization and project name');
  }
  const answer = await timedGet(`${projectUrl(organization, project)}?api-version=${AZURE_DEVOPS_API_VERSION}`, headersFor(token), send, HOST_NAME);
  if (answer.response.status !== HTTP_STATUS.ok) {
    throw answer.response.status === HTTP_STATUS.notFound ? new SourceReadError('Project not found, or the token cannot read it') : failure(answer.response.status);
  }
  const listed = (parseJson(await answer.body()) as {value?: unknown} | null)?.value;
  if (!Array.isArray(listed)) {
    throw new SourceReadError('Azure DevOps answered in an unexpected shape');
  }
  // Azure DevOps lists a project's repositories in one answer (no pages): past the cap, the rest are left unread, and it says so.
  const repositories: ListedRepository[] = listed
    .slice(0, DISCOVERY_MAX_REPOSITORIES)
    .map((repo: {name?: unknown; isDisabled?: unknown; isFork?: unknown}) => ({name: repo?.name, description: null, isArchived: repo?.isDisabled === true, isFork: repo?.isFork === true}));
  return {repositories, isCapped: listed.length > DISCOVERY_MAX_REPOSITORIES, total: listed.length};
}

/** [84] The sign-in name (an email for a Microsoft account) of whoever pushed last, or null when nobody has. */
export async function latestPusherEmail(organization: string, project: string, name: string, token: string, send: typeof fetch = fetch): Promise<string | null> {
  if (!isAzureRepositoryName(organization, project, name)) {
    throw new SourceReadError('Not an Azure DevOps organization, project and repository name');
  }
  const answer = await timedGet(`${projectUrl(organization, project)}/${encodeURIComponent(name)}/pushes?$top=1&api-version=${AZURE_DEVOPS_API_VERSION}`, headersFor(token), send, HOST_NAME);
  if (answer.response.status !== HTTP_STATUS.ok) {
    throw failure(answer.response.status);
  }
  const uniqueName = (parseJson(await answer.body()) as {value?: {pushedBy?: {uniqueName?: unknown}}[]} | null)?.value?.[0]?.pushedBy?.uniqueName;
  return typeof uniqueName === 'string' ? uniqueName : null;
}
