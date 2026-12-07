import {GIT_URL_PREFIX, NPM_REGISTRY_HOSTS, NPM_TARBALL_PATH_PATTERN, SOURCE_HOST_MAX_LENGTH, SOURCE_HOST_PATTERN, URL_SCHEME_SEPARATOR} from '@/lib/constants';

/**
 * [157] Where a package was downloaded from, when that was not the npm registry: the host of its lockfile entry's
 * download URL (`resolved` in package-lock.json), such as `cdn.sheetjs.com` for a vendor's tarball or `github.com` for a
 * git URL. Only the host is kept, never the path or any credentials the URL holds. Null for a package from the npm
 * registry or [159] a private mirror of it, one with no URL (an older lockfile, a local folder), and anything that is not a plain host name: the
 * lockfile is untrusted. Pure, so the deploy action's copy (`.github/actions/deploy-report/deploy-report.mjs`) is tested
 * against it.
 */
export function sourceHostOf(resolved: unknown): string | null {
  // A version such as 1.2.3 is no URL: told apart without parsing, as a lockfile has thousands of them.
  if (typeof resolved !== 'string' || !resolved.includes(URL_SCHEME_SEPARATOR)) {
    return null;
  }
  const isGit = resolved.startsWith(GIT_URL_PREFIX);
  let parsed: URL;
  try {
    parsed = new URL(isGit ? resolved.slice(GIT_URL_PREFIX.length) : resolved);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  const isNpmMirror = !isGit && NPM_TARBALL_PATH_PATTERN.test(parsed.pathname);
  return isSourceHost(host) && !NPM_REGISTRY_HOSTS.includes(host) && !isNpmMirror ? host : null;
}

/** A host name App Register stores and shows: lower-case DNS labels, at most SOURCE_HOST_MAX_LENGTH characters. */
export function isSourceHost(value: unknown): value is string {
  return typeof value === 'string' && value.length <= SOURCE_HOST_MAX_LENGTH && SOURCE_HOST_PATTERN.test(value);
}
