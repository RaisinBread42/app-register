import {and, eq, inArray} from 'drizzle-orm';
import {ANY_VERSION_RANGE, BYTES_PER_MB, CHANGE_KIND, DEPENDENCY_IMPORT_MAX_BYTES, DEPENDENCY_SOURCE, MANIFEST_FILE, MANIFEST_FILES, SYNC_SOURCE, type ChangeKind, type Lockfile, type ManifestFile} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import {appDependencies} from '@/lib/db/schema';
import {lockActiveApp} from './app-scope';
import {recordPackageChanges, type ChangeSource} from './change-log';
import {dependencyName, dependencyVersion} from './dependencies';
import {clearFoundAdvisories} from './dependency-advisories';
import {UNCHECKED} from './dependency-health';
import {ValidationError} from './errors';
import {stripRange} from './package-versions';
import {isPlainObject} from './validation';
import {applyIndirectPackages, recordIndirectChange} from './indirect-packages';
import {indirectRuntimePackages, type DirectInstall, type IndirectPackage} from './lockfile-tree';
import {recordPackageFile} from './package-files';
import {isPnpmLockfile, readPnpmLockfile} from './pnpm-lockfile';
import {isYarnLockfile, readYarnLockfile} from './yarn-lockfile';
import {BUN_BINARY_ADVICE} from '@/lib/ui/copy';
import {isBunBinaryLockfile, isBunLockfile, readBunLockfile} from './bun-lockfile';
import {recordDriftBeforeEdit} from './score-history';

/**
 * Import of an npm `package.json` or `package-lock.json`, or [132] pnpm's `pnpm-lock.yaml`: the request body is
 * the file itself. The direct dependencies are the app's dependencies. A lockfile (npm 7+) gives
 * the exact installed versions; a package.json gives its ranges with the
 * operators stripped (`^16.4.6` → `16.4.6`). [130] A lockfile also gives the indirect runtime
 * packages (`lockfile-tree.ts`), kept apart in `indirect-packages.ts`.
 */

export type ImportedPackage = {name: string; currentVersion: string; isDev: boolean};

/** How many dependencies an import added, updated to a new version, left as they were, and removed. */
export type ImportSummary = {added: number; updated: number; unchanged: number; removed: number};

type Ranges = Record<string, string>;
type Installed = Record<string, unknown>;

/**
 * The lists of direct dependencies, least important first: a name in several
 * lists is recorded once, as the last list here has it (so a runtime dependency
 * wins over a dev one). Optional dependencies are runtime dependencies.
 */
const SECTIONS = [
  {key: 'devDependencies', isDev: true},
  {key: 'optionalDependencies', isDev: false},
  {key: 'dependencies', isDev: false},
] as const;

const LOCKFILE_ROOT = '';
const LOCKFILE_MODULES_PREFIX = 'node_modules/';
/** `"forms-old": "npm:quill-forms@^3.9.0"` installs quill-forms under another name. */
const ALIAS_PREFIX = 'npm:';
/** [133] A body that starts as a lockfile-and-package.json pair does; a real package file never has these keys first. */
const PAIR_START = /^\s*\{\s*"(?:lockfile|packageJson|fileName)"\s*:/;
/** [134] `fileName` tells npm-shrinkwrap.json from package-lock.json: the two are the same format. */
const PAIR_KEYS = ['lockfile', 'packageJson', 'fileName'];
const NOT_A_PACKAGE_FILE =
  'This is not a package.json or package-lock.json: it has no "dependencies", "devDependencies" or "optionalDependencies"';

/** The direct dependencies a package file lists, each once, under its real package name. */
export function parsePackageFile(text: string, packageJson: string | null = null, fileName: ManifestFile | null = null): ImportedPackage[] {
  return readPackages(text, packageJson, fileName).packages;
}

/**
 * [130] What a package file gives: its direct dependencies and, for a lockfile, its indirect runtime packages with the
 * direct ones that bring each in. `indirect` is null for a package.json, which cannot say what is installed.
 * [132] And which file it was (told from its text: JSON is npm's, YAML starting with lockfileVersion is pnpm's), and
 * the projects of a pnpm workspace that were not read.
 */
export type PackageFileRead = {file: ManifestFile; packages: ImportedPackage[]; indirect: IndirectPackage[] | null; unreadImporters: string[]};

export function readPackages(text: string, packageJson: string | null = null, fileName: ManifestFile | null = null): PackageFileRead {
  if (Buffer.byteLength(text) > DEPENDENCY_IMPORT_MAX_BYTES) {
    throw new ValidationError(`The file is larger than ${DEPENDENCY_IMPORT_MAX_BYTES / BYTES_PER_MB} MB`);
  }
  const pair = packageJson === null ? packageFilePair(text) : null;
  if (pair) {
    return readPackages(pair.lockfile, pair.packageJson, pair.fileName);
  }
  if (isBunBinaryLockfile(text)) {
    throw new ValidationError(BUN_BINARY_ADVICE);
  }
  if (isBunLockfile(text)) {
    return {file: MANIFEST_FILE.bunLockfile, ...readBunLockfile(text)};
  }
  if (isPnpmLockfile(text)) {
    return {file: MANIFEST_FILE.pnpmLockfile, ...readPnpmLockfile(text)};
  }
  if (isYarnLockfile(text)) {
    return {file: MANIFEST_FILE.yarnLockfile, ...readYarnLockfile(text, packageJson)};
  }
  const {root, installed, isLockfile} = readPackageFile(text);

  const packages = new Map<string, ImportedPackage>();
  const direct: DirectInstall[] = [];
  for (const {key, isDev} of SECTIONS) {
    const inSection = new Set<string>();
    for (const [listedAs, range] of Object.entries(ranges(root[key], key))) {
      const {name, currentVersion} = importedPackage(listedAs, range, installed);
      const nameKey = name.toLowerCase();
      if (inSection.has(nameKey)) {
        throw new ValidationError(`"${name}" is listed more than once in "${key}"`);
      }
      inSection.add(nameKey);
      packages.set(nameKey, {name, currentVersion, isDev});
      direct.push({listedAs, name, version: currentVersion, isDev});
    }
  }
  // A name in several lists counts as the last list has it: a runtime dependency wins over a dev one.
  const runtime = direct.map((item) => ({...item, isDev: packages.get(item.name.toLowerCase())!.isDev}));
  return {
    // [134] npm-shrinkwrap.json is the same format as package-lock.json: only its name, when known, tells them apart.
    file: isLockfile ? (fileName === MANIFEST_FILE.npmShrinkwrap ? MANIFEST_FILE.npmShrinkwrap : MANIFEST_FILE.npmLockfile) : MANIFEST_FILE.packageJson,
    packages: [...packages.values()],
    indirect: isLockfile ? indirectRuntimePackages(installed, runtime) : null,
    unreadImporters: [],
  };
}

/**
 * [133] A lockfile sent with its package.json, as one JSON body: `{"lockfile": "<text>", "packageJson": "<text>"}`. A
 * yarn.lock needs package.json to say which packages are direct and which are dev-only. Null for any other body.
 */
function packageFilePair(text: string): {lockfile: string; packageJson: string | null; fileName: ManifestFile | null} | null {
  if (!PAIR_START.test(text)) {
    return null;
  }
  try {
    const body: unknown = JSON.parse(text);
    if (!isPlainObject(body) || typeof body.lockfile !== 'string' || Object.keys(body).some((key) => !PAIR_KEYS.includes(key))) {
      return null;
    }
    const packageJson = body.packageJson === undefined ? null : body.packageJson;
    const fileName = body.fileName === undefined ? null : body.fileName;
    if ((packageJson === null || typeof packageJson === 'string') && (fileName === null || (MANIFEST_FILES as readonly unknown[]).includes(fileName))) {
      return {lockfile: body.lockfile, packageJson, fileName: fileName as ManifestFile | null};
    }
  } catch {
    // Not a pair: read as a package file, which says why it is refused.
  }
  return null;
}

/** [85] One package that an import or a deploy report added, removed or moved to another version. */
export type PackageChange = {kind: ChangeKind; name: string; from: string | null; to: string | null};

export type ApplyOptions = {
  /** An add-only import (an AI agent's, [59]) removes nothing. */
  isAddOnly?: boolean;
  /**
   * [85] The nightly re-read of an app that production deploys report on: deploys say what runs, so the re-read only
   * adds packages the app lacks, and never changes a version or removes one.
   */
  isNewPackagesOnly?: boolean;
  /**
   * [85] The pipeline component of a production deploy report. A report lists what runs, not what builds it: it never
   * marks a package as a dev dependency or not, removes only what the same component reported before, and leaves the
   * advisories of a changed version in place (the follow-up check decides whether they still apply).
   */
  deployComponent?: string;
  /** [85] Who said so: the facts of what changed are recorded in the change log, with the build when a deploy did. */
  changeSource?: ChangeSource;
  /** [132] A repository read: the other lockfiles it found besides the one it read, for the tab's warning. */
  otherLockfiles?: readonly Lockfile[];
  /** [133] A repository read: its package.json, which a yarn.lock needs beside it. */
  packageJson?: string | null;
  /** [134] A repository read: which file it read (npm-shrinkwrap.json looks like package-lock.json). */
  fileName?: ManifestFile | null;
  /** [134] A repository read: lockfiles it found that cannot be read (bun.lockb). */
  binaryLockfiles?: readonly string[];
};

type DependencyRow = typeof appDependencies.$inferSelect;

/** What a list of packages would do to an app's dependencies, by name (case-insensitive). */
type PackagePlan = {
  added: ImportedPackage[];
  changed: {row: DependencyRow; to: ImportedPackage}[];
  unchanged: {row: DependencyRow; to: ImportedPackage}[];
  gone: DependencyRow[];
};

function planPackages(existing: DependencyRow[], packages: ImportedPackage[], options: ApplyOptions): PackagePlan {
  const byName = new Map(existing.map((row) => [row.name.toLowerCase(), row]));
  const plan: PackagePlan = {added: [], changed: [], unchanged: [], gone: []};
  for (const item of packages) {
    const row = byName.get(item.name.toLowerCase());
    byName.delete(item.name.toLowerCase());
    if (!row) {
      plan.added.push(item);
    } else if (row.currentVersion !== item.currentVersion && !options.isNewPackagesOnly) {
      plan.changed.push({row, to: item});
    } else {
      plan.unchanged.push({row, to: item});
    }
  }
  // Dependencies added by hand are never removed; a deploy removes only what its own component reported.
  const isRemoving = !options.isAddOnly && !options.isNewPackagesOnly;
  const isRemovable = (row: DependencyRow) =>
    row.source === DEPENDENCY_SOURCE.import && (options.deployComponent === undefined || (row.deployComponent === options.deployComponent && !row.isDev));
  plan.gone = isRemoving ? [...byName.values()].filter(isRemovable) : [];
  return plan;
}

function changesOf(plan: PackagePlan): PackageChange[] {
  return [
    ...plan.added.map((item) => ({kind: CHANGE_KIND.packageAdded, name: item.name, from: null, to: item.currentVersion})),
    ...plan.changed.map(({row, to}) => ({kind: CHANGE_KIND.packageChanged, name: row.name, from: row.currentVersion, to: to.currentVersion})),
    ...plan.gone.map((row) => ({kind: CHANGE_KIND.packageRemoved, name: row.name, from: row.currentVersion, to: null})),
  ];
}

const appRows = (workspaceId: string, appId: string) => and(eq(appDependencies.workspaceId, workspaceId), eq(appDependencies.appId, appId));

/**
 * [85] How a list of packages differs from the app's dependencies, without changing them: a deploy to an environment
 * other than production is recorded as facts only.
 */
export async function comparePackages(db: AppDatabase, workspaceId: string, appId: string, packages: ImportedPackage[], options: ApplyOptions = {}): Promise<PackageChange[]> {
  return changesOf(planPackages(await db.select().from(appDependencies).where(appRows(workspaceId, appId)), packages, options));
}

/**
 * Makes an app's dependencies match a package file, by name (case-insensitive):
 * new names are added, known names get the file's version, and names the file no
 * longer lists are removed, but only if an earlier import created them.
 * Dependencies added by hand are never removed, and an add-only import (an AI agent's, [59]) removes nothing.
 *
 * Imports of one app run one at a time: each holds the app's row until it
 * commits, so two builds posting at once both succeed.
 */
export async function importDependencies(
  db: AppDatabase,
  workspaceId: string,
  appId: string,
  fileText: string,
  options: ApplyOptions = {},
): Promise<ImportSummary> {
  const {file, packages, indirect, unreadImporters} = readPackages(fileText, options.packageJson ?? null, options.fileName ?? null);
  await recordDriftBeforeEdit(db, workspaceId, appId);
  return db.transaction(async (tx) => {
    await lockActiveApp(tx, workspaceId, appId);
    const {summary} = await applyPackages(tx, workspaceId, appId, packages, options);
    // [132] Which file it was, so the tab names it, and what it left aside.
    await recordPackageFile(tx, workspaceId, appId, {file, otherLockfiles: options.otherLockfiles ?? [], unreadImporters, binaryLockfiles: options.binaryLockfiles ?? []}, options.changeSource?.occurredAt ?? new Date());
    // [130] A lockfile also gives the indirect packages; a package.json cannot, so they are left as they are. Their one
    // summary line is a fact for every import: a file someone imported, with no other source, is a package file import.
    if (indirect !== null) {
      const changed = await applyIndirectPackages(tx, workspaceId, appId, indirect, options);
      await recordIndirectChange(tx, workspaceId, appId, changed, options.changeSource ?? {source: SYNC_SOURCE.fileImport, occurredAt: new Date()});
    }
    return summary;
  });
}

/**
 * Applies a list of packages to an app whose row the caller already holds (`lockActiveApp`), and answers what changed.
 * With `changeSource`, each change is a fact in the change log and a new package of a known vendor is a proposal.
 */
export async function applyPackages(
  tx: AppDatabase,
  workspaceId: string,
  appId: string,
  packages: ImportedPackage[],
  options: ApplyOptions = {},
): Promise<{summary: ImportSummary; changes: PackageChange[]}> {
  const existing = await tx.select().from(appDependencies).where(appRows(workspaceId, appId)).for('update');
  const plan = planPackages(existing, packages, options);
  const isDeploy = options.deployComponent !== undefined;
  const component = isDeploy ? {deployComponent: options.deployComponent} : {};
  const keepsDevFlag = isDeploy || Boolean(options.isNewPackagesOnly);

  for (const {name, currentVersion, isDev} of plan.added) {
    await tx.insert(appDependencies).values({id: newId(), workspaceId, appId, name, currentVersion, isDev, source: DEPENDENCY_SOURCE.import, ...component});
  }
  for (const {row, to} of plan.changed) {
    await tx
      .update(appDependencies)
      .set({currentVersion: to.currentVersion, isDev: keepsDevFlag ? row.isDev : to.isDev, ...component, ...UNCHECKED})
      .where(eq(appDependencies.id, row.id));
    // What monitoring found was about the old version. A deploy keeps it until the follow-up check answers for the new one.
    if (!isDeploy) {
      await clearFoundAdvisories(tx, row);
    }
  }
  for (const {row, to} of plan.unchanged) {
    const isDev = keepsDevFlag ? row.isDev : to.isDev;
    if (row.isDev !== isDev || (isDeploy && row.deployComponent !== options.deployComponent)) {
      await tx.update(appDependencies).set({isDev, ...component}).where(eq(appDependencies.id, row.id));
    }
  }
  if (plan.gone.length > 0) {
    await tx.delete(appDependencies).where(
      inArray(
        appDependencies.id,
        plan.gone.map((row) => row.id),
      ),
    );
  }
  const changes = changesOf(plan);
  if (options.changeSource) {
    await recordPackageChanges(tx, workspaceId, appId, changes, options.changeSource);
  }
  return {summary: {added: plan.added.length, updated: plan.changed.length, unchanged: plan.unchanged.length, removed: plan.gone.length}, changes};
}

/**
 * Where the direct dependencies are listed (`root`) and, for a lockfile, what is
 * installed (`installed`, keyed `node_modules/<name>`).
 * A file counts as a package file only when it is a lockfile with a `packages`
 * section, or has at least one of the dependency lists (an empty one counts).
 * Anything else is refused, so a stray JSON file can never empty an app's dependencies.
 */
function readPackageFile(text: string): {root: Record<string, unknown>; installed: Installed; isLockfile: boolean} {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    throw new ValidationError('The file must be package.json, package-lock.json, npm-shrinkwrap.json, pnpm-lock.yaml, bun.lock or yarn.lock (with its package.json), sent as the request body');
  }
  if (!isPlainObject(file)) {
    throw new ValidationError(NOT_A_PACKAGE_FILE);
  }
  if (file.lockfileVersion !== undefined) {
    const root = isPlainObject(file.packages) ? file.packages[LOCKFILE_ROOT] : undefined;
    if (!isPlainObject(file.packages) || !isPlainObject(root)) {
      throw new ValidationError(
        'This package-lock.json has no "packages" section: create it with npm 7 or newer, or send package.json',
      );
    }
    return {root, installed: file.packages, isLockfile: true};
  }
  if (SECTIONS.every(({key}) => file[key] === undefined)) {
    throw new ValidationError(NOT_A_PACKAGE_FILE);
  }
  return {root: file, installed: {}, isLockfile: false};
}

/** A `{name: range}` section, or a 400 when it is anything else. */
function ranges(section: unknown, label: string): Ranges {
  if (section === undefined) {
    return {};
  }
  if (!isPlainObject(section) || Object.values(section).some((range) => typeof range !== 'string')) {
    throw new ValidationError(`"${label}" must map package names to versions`);
  }
  return section as Ranges;
}

/**
 * One listed dependency as it is recorded.
 * - Name: the real package name, not an alias (the lockfile entry's `name`, or the
 *   name inside `npm:<name>@<range>`).
 * - Version: the installed version from a lockfile; otherwise the range with its
 *   operators stripped. An empty range means any version (`*`).
 */
function importedPackage(listedAs: string, range: string, installed: Installed): {name: string; currentVersion: string} {
  const alias = parseAlias(range.trim());
  const entry = installed[LOCKFILE_MODULES_PREFIX + listedAs];
  const lockfile = isPlainObject(entry) ? entry : {};
  const written = (alias?.range ?? range).trim() || ANY_VERSION_RANGE;

  const name = dependencyName(typeof lockfile.name === 'string' ? lockfile.name : (alias?.name ?? listedAs));
  const version = typeof lockfile.version === 'string' ? lockfile.version : stripRange(written);
  return {name, currentVersion: dependencyVersion(version, `version of ${name}`)};
}

/** `npm:quill-forms@^3.9.0` → quill-forms and `^3.9.0`; `npm:@harbor/ui-kit` → any version. Null when the range is no alias. */
function parseAlias(range: string): {name: string; range: string} | null {
  if (!range.startsWith(ALIAS_PREFIX)) {
    return null;
  }
  const target = range.slice(ALIAS_PREFIX.length);
  // A scoped name starts with "@", so only a later "@" separates the version.
  const at = target.lastIndexOf('@');
  return at > 0 ? {name: target.slice(0, at), range: target.slice(at + 1)} : {name: target, range: ANY_VERSION_RANGE};
}
