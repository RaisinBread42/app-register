import {BUN_BINARY_LOCKFILE, LOCKFILES, MANIFEST_FILE, NPM_LOCKFILE_PREFERENCE, PACKAGE_MANAGER_LOCKFILE, type Lockfile, type ManifestFile} from '@/lib/constants';

/**
 * [132] Which package file of a repository is read, when it has several (GitHub and Azure DevOps reads both use it):
 * 1. package.json's `packageManager` field decides (`pnpm@9.15.0` → pnpm-lock.yaml, `npm@10.9.0` → package-lock.json);
 * 2. without it (or when the lockfile it names is missing), the only lockfile present is read;
 * 3. with several, the one changed most recently in the repository is read, and the others are named so the tab can
 *    warn that it found them (a tie, or dates that cannot be read, goes to the first in LOCKFILES);
 * 4. with no lockfile, package.json itself.
 */

/**
 * [133] `packageJson`: the repository's package.json, read with any lockfile (a yarn.lock needs it beside it).
 * [134] `hasBinaryLockfile`: a bun.lockb is there (never read), so the tab can say how to make bun.lock.
 */
export type ChosenManifest = {file: ManifestFile; text: string; otherLockfiles: Lockfile[]; packageJson: string | null; hasBinaryLockfile: boolean};

/** A file's text at the repository root, or null when it has none; throws when the code host refuses or it is too large. */
export type FetchFile = (file: ManifestFile) => Promise<string | null>;
/** When the last commit on the default branch changed a file, in ms since 1970; null when it cannot be told. */
export type LastChanged = (file: Lockfile) => Promise<number | null>;
/** [134] Whether the repository root has a file, without reading it (bun.lockb is binary). */
export type HasFile = (file: string) => Promise<boolean>;

/**
 * [134] npm-shrinkwrap.json and package-lock.json are one tool's: npm reads the shrinkwrap when both are there, so
 * the other is dropped, not counted as a second lockfile; `npm@…` names whichever of them is present.
 */
export async function chooseManifest(fetchFile: FetchFile, lastChanged: LastChanged, hasFile: HasFile): Promise<ChosenManifest | null> {
  const packageJson = await fetchFile(MANIFEST_FILE.packageJson);
  const named = packageManagerLockfile(packageJson);
  const namedFiles = named === MANIFEST_FILE.npmLockfile ? NPM_LOCKFILE_PREFERENCE : named ? [named] : [];
  for (const file of namedFiles) {
    const text = await fetchFile(file);
    if (text !== null) {
      return {file, text, otherLockfiles: [], packageJson, hasBinaryLockfile: false};
    }
  }
  const found: {file: Lockfile; text: string}[] = [];
  for (const file of LOCKFILES.filter((lockfile) => !namedFiles.includes(lockfile))) {
    const text = await fetchFile(file);
    if (text !== null) {
      found.push({file, text});
    }
  }
  const hasBinaryLockfile = await hasFile(BUN_BINARY_LOCKFILE);
  const npmFiles = found.filter(({file}) => NPM_LOCKFILE_PREFERENCE.includes(file));
  const candidates = npmFiles.length > 1 ? found.filter(({file}) => file !== NPM_LOCKFILE_PREFERENCE[1]) : found;
  if (candidates.length === 0) {
    return packageJson === null ? null : {file: MANIFEST_FILE.packageJson, text: packageJson, otherLockfiles: [], packageJson, hasBinaryLockfile};
  }
  // A bun.lockb beside another lockfile still gets its advice: bun.lock, not that other file, is what Bun would keep current.
  const isBinaryNoted = (file: ManifestFile) => hasBinaryLockfile && file !== MANIFEST_FILE.bunLockfile;
  if (candidates.length === 1) {
    return {...candidates[0], otherLockfiles: [], packageJson, hasBinaryLockfile: isBinaryNoted(candidates[0].file)};
  }
  const changed = await Promise.all(candidates.map(({file}) => lastChanged(file)));
  const newest = changed.reduce<number>((best, time, index) => ((time ?? -Infinity) > (changed[best] ?? -Infinity) ? index : best), 0);
  return {...candidates[newest], otherLockfiles: candidates.filter((_, index) => index !== newest).map(({file}) => file), packageJson, hasBinaryLockfile: isBinaryNoted(candidates[newest].file)};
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
