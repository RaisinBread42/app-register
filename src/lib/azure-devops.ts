import {AZURE_DEVOPS_API_VERSION, AZURE_DEVOPS_URL, HTTP_STATUS, MANIFEST_FILES} from '@/lib/constants';
import {parseJson, SourceReadError, timedGet, type RepositoryRead} from '@/lib/source-read';

/**
 * [43] The only calls App Register makes to Azure DevOps Repos, all read-only, with a personal access token limited to
 * Code (Read) (D11):
 * 1. GET {org}/{project}/_apis/git/repositories/{repo}: the repository's metadata (default branch, whether it is disabled).
 * 2. GET …/repositories/{repo}/pushes?$top=1: when it was last pushed to (the answer names who pushed; only the date is kept).
 * 3. GET …/repositories/{repo}/items?path=/{file} on the default branch: the raw text of one agreed manifest file at the
 *    repository root (MANIFEST_FILES, in order), and nothing else. A file larger than the import limit is not read.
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

export async function readAzureRepository(organization: string, project: string, name: string, token: string, send: typeof fetch = fetch): Promise<RepositoryRead> {
  if (!isAzureRepositoryName(organization, project, name)) {
    throw new SourceReadError('Not an Azure DevOps organization, project and repository name');
  }
  const headers = {authorization: `Basic ${Buffer.from(`:${token}`).toString('base64')}`, accept: 'application/json'};
  const repoUrl = `${AZURE_DEVOPS_URL}/${encodeURIComponent(organization)}/${encodeURIComponent(project)}/_apis/git/repositories/${encodeURIComponent(name)}`;
  const version = `api-version=${AZURE_DEVOPS_API_VERSION}`;
  const meta = await timedGet(`${repoUrl}?${version}`, headers, send, HOST_NAME);
  if (meta.response.status !== HTTP_STATUS.ok) {
    throw failure(meta.response.status);
  }
  const repo = parseJson(await meta.body()) as {defaultBranch?: unknown; isDisabled?: unknown} | null;
  const branch = typeof repo?.defaultBranch === 'string' && repo.defaultBranch.startsWith(BRANCH_PREFIX) ? repo.defaultBranch.slice(BRANCH_PREFIX.length) : '';
  if (!repo || branch === '') {
    throw new SourceReadError('The repository has no default branch yet, or Azure DevOps answered in an unexpected shape');
  }
  // A disabled repository can no longer be read: say so (shown as archived) and keep what was read of it before.
  if (repo.isDisabled === true) {
    return {defaultBranch: branch, pushedAt: undefined, isArchived: true, manifest: null};
  }
  const pushes = await timedGet(`${repoUrl}/pushes?$top=1&${version}`, headers, send, HOST_NAME);
  if (pushes.response.status !== HTTP_STATUS.ok) {
    throw failure(pushes.response.status);
  }
  // The answer names who pushed; only the date is kept.
  const pushedAt = (parseJson(await pushes.body()) as {value?: {date?: unknown}[]} | null)?.value?.[0]?.date;
  const read: RepositoryRead = {defaultBranch: branch, pushedAt: typeof pushedAt === 'string' ? pushedAt : null, isArchived: false, manifest: null};
  for (const file of MANIFEST_FILES) {
    const query = new URLSearchParams({path: `/${file}`, 'versionDescriptor.versionType': 'branch', 'versionDescriptor.version': branch, $format: 'octetStream', 'api-version': AZURE_DEVOPS_API_VERSION});
    const answer = await timedGet(`${repoUrl}/items?${query}`, headers, send, HOST_NAME);
    if (answer.response.status === HTTP_STATUS.notFound) {
      continue;
    }
    if (answer.response.status !== HTTP_STATUS.ok) {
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
