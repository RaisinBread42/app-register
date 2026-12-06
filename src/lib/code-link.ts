import {AZURE_DEVOPS_GIT_SEGMENT, AZURE_DEVOPS_LEGACY_HOST_SUFFIX, AZURE_DEVOPS_WEB_HOST, GIT_SUFFIX, GITHUB_WEB_HOSTS, SOURCE_PROVIDER, WEB_PROTOCOLS, type SourceProvider} from '@/lib/constants';

/**
 * [143] The repository an application's Code link (`apps.repository_url`) names, when it is on GitHub or Azure DevOps:
 * the one place that says where its code is. Read from the address only; nothing is fetched. Shared by the server (which
 * links and reads it) and the page (which says what is read and why).
 */

export type CodeLinkRepository = {provider: SourceProvider; owner: string; project: string | null; name: string};

/** The address's path segments as typed (`My%20Project` is `My Project`), or null when one cannot be decoded. */
function segmentsOf(url: URL): string[] | null {
  try {
    return url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return null;
  }
}

/** GitHub: `github.com/{owner}/{repository}`, with or without `.git` or a page inside the repository after it. */
function gitHubRepository(segments: string[]): CodeLinkRepository | null {
  const [owner, repository] = segments;
  const name = repository?.endsWith(GIT_SUFFIX) ? repository.slice(0, -GIT_SUFFIX.length) : repository;
  return owner && name ? {provider: SOURCE_PROVIDER.github, owner, project: null, name} : null;
}

/** Azure DevOps: `dev.azure.com/{organization}/{project}/_git/{repository}`, or `{organization}.visualstudio.com/{project}/_git/{repository}`. */
function azureRepository(host: string, segments: string[]): CodeLinkRepository | null {
  const git = segments.indexOf(AZURE_DEVOPS_GIT_SEGMENT);
  const isModern = host === AZURE_DEVOPS_WEB_HOST && git === 2;
  const isLegacy = host.endsWith(AZURE_DEVOPS_LEGACY_HOST_SUFFIX) && git >= 1;
  const owner = isModern ? segments[0] : isLegacy ? host.slice(0, -AZURE_DEVOPS_LEGACY_HOST_SUFFIX.length) : '';
  const project = segments[git - 1];
  const name = segments[git + 1];
  return owner && project && name ? {provider: SOURCE_PROVIDER.azureDevOps, owner, project, name} : null;
}

/** The repository a Code link names on GitHub or Azure DevOps; null for none, another host, or an address that names no repository. */
export function codeLinkRepository(url: string | null): CodeLinkRepository | null {
  let parsed: URL;
  try {
    parsed = new URL(url ?? '');
  } catch {
    return null;
  }
  const segments = WEB_PROTOCOLS.includes(parsed.protocol) ? segmentsOf(parsed) : null;
  if (!segments) {
    return null;
  }
  return GITHUB_WEB_HOSTS.includes(parsed.hostname) ? gitHubRepository(segments) : azureRepository(parsed.hostname, segments);
}

/** How the register names a repository: `owner/repository` on GitHub, `organization/project/repository` on Azure DevOps. */
export function repositoryPath(repository: {owner: string; project: string | null; name: string}): string {
  return [repository.owner, repository.project, repository.name].filter(Boolean).join('/');
}

/** Whether a linked repository is the one the Code link names. Code hosts ignore case in these names. */
export function isCodeLinkRepository(code: CodeLinkRepository, linked: {provider: SourceProvider; owner: string; project: string | null; name: string}): boolean {
  return code.provider === linked.provider && repositoryPath(code).toLowerCase() === repositoryPath(linked).toLowerCase();
}
