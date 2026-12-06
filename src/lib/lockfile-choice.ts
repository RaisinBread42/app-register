import {LOCKFILES, MANIFEST_FILE, PACKAGE_MANAGER_LOCKFILE, type Lockfile, type ManifestFile} from '@/lib/constants';

/**
 * [132] Which package file of a repository is read, when it has several (GitHub and Azure DevOps reads both use it):
 * 1. package.json's `packageManager` field decides (`pnpm@9.15.0` → pnpm-lock.yaml, `npm@10.9.0` → package-lock.json);
 * 2. without it (or when the lockfile it names is missing), the only lockfile present is read;
 * 3. with several, the one changed most recently in the repository is read, and the others are named so the tab can
 *    warn that it found them (a tie, or dates that cannot be read, goes to the first in LOCKFILES);
 * 4. with no lockfile, package.json itself.
 */

/** [133] `packageJson`: the repository's package.json, read with any lockfile (a yarn.lock needs it beside it). */
export type ChosenManifest = {file: ManifestFile; text: string; otherLockfiles: Lockfile[]; packageJson: string | null};

/** A file's text at the repository root, or null when it has none; throws when the code host refuses or it is too large. */
export type FetchFile = (file: ManifestFile) => Promise<string | null>;
/** When the last commit on the default branch changed a file, in ms since 1970; null when it cannot be told. */
export type LastChanged = (file: Lockfile) => Promise<number | null>;

export async function chooseManifest(fetchFile: FetchFile, lastChanged: LastChanged): Promise<ChosenManifest | null> {
  const packageJson = await fetchFile(MANIFEST_FILE.packageJson);
  const named = packageManagerLockfile(packageJson);
  if (named) {
    const text = await fetchFile(named);
    if (text !== null) {
      return {file: named, text, otherLockfiles: [], packageJson};
    }
  }
  const found: {file: Lockfile; text: string}[] = [];
  for (const file of LOCKFILES.filter((lockfile) => lockfile !== named)) {
    const text = await fetchFile(file);
    if (text !== null) {
      found.push({file, text});
    }
  }
  if (found.length === 0) {
    return packageJson === null ? null : {file: MANIFEST_FILE.packageJson, text: packageJson, otherLockfiles: [], packageJson};
  }
  if (found.length === 1) {
    return {...found[0], otherLockfiles: [], packageJson};
  }
  const changed = await Promise.all(found.map(({file}) => lastChanged(file)));
  const newest = changed.reduce<number>((best, time, index) => ((time ?? -Infinity) > (changed[best] ?? -Infinity) ? index : best), 0);
  return {...found[newest], otherLockfiles: found.filter((_, index) => index !== newest).map(({file}) => file), packageJson};
}

/** The lockfile package.json's `packageManager` names ("pnpm@9.15.0+sha512…"), or null for none, another tool, or no package.json. */
export function packageManagerLockfile(packageJson: string | null): Lockfile | null {
  let field: unknown;
  try {
    field = packageJson === null ? null : (JSON.parse(packageJson) as {packageManager?: unknown} | null)?.packageManager;
  } catch {
    return null;
  }
  if (typeof field !== 'string') {
    return null;
  }
  const tool = field.split('@')[0].trim().toLowerCase();
  return Object.hasOwn(PACKAGE_MANAGER_LOCKFILE, tool) ? PACKAGE_MANAGER_LOCKFILE[tool] : null;
}
