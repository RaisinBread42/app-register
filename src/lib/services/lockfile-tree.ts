import {DEPENDENCY_VERSION_MAX_LENGTH, INDIRECT_NESTING_MAX, INDIRECT_VIA_MAX, INDIRECT_WALK_MAX_STEPS} from '@/lib/constants';
import {sourceHostOf} from './package-origin';
import {isNpmPackageName} from './package-sources';
import {isPlainObject} from './validation';

/**
 * [130] The indirect runtime packages of an npm lockfile (v2 or v3, `packages` section): every package it installs that
 * is not a direct dependency, once per name and version, with the direct runtime dependencies that bring it in. Worked
 * out from the lockfile alone, the way Node finds a package: from the folder that needs it, up through each enclosing
 * `node_modules`. Pure, so the deploy action's copy (`.github/actions/deploy-report/deploy-report.mjs`) is tested
 * against it.
 */

/**
 * One indirect package: its real name (an alias resolved), the version installed, and up to INDIRECT_VIA_MAX direct
 * packages that bring it in. [157] `sourceHost` as for a direct package (`ImportedPackage`): the host it was downloaded
 * from when not the npm registry, null for the registry, left out when the source does not say.
 */
export type IndirectPackage = {name: string; version: string; via: string[]; viaCount: number; sourceHost?: string | null};

/** A direct dependency as the root lists it: under `listedAs` in node_modules, recorded as `name` at `version`. */
export type DirectInstall = {listedAs: string; name: string; version: string; isDev: boolean};

type Installed = Record<string, unknown>;

const MODULES = 'node_modules/';
const NESTED_MODULES = `/${MODULES}`;
/** What a package needs at run time: its own dependencies, the optional ones, and the peers npm 7+ installs. */
const NEEDS = ['dependencies', 'optionalDependencies', 'peerDependencies'] as const;
/** Whitespace or a control character: no version written by npm has one. */
const WHITESPACE_OR_CONTROL = /[\s\u0000-\u001f\u007f-\u009f]/;

/**
 * The indirect runtime packages of a lockfile's `packages` section, by name then version. Only runtime dependencies count
 * as direct here: a package listed in devDependencies that a runtime package needs (the lockfile does not mark it dev)
 * runs in production, so it is an indirect package, and the walk goes through it to what it needs.
 */
export function indirectRuntimePackages(installed: Installed, direct: DirectInstall[]): IndirectPackage[] {
  const runtime = direct.filter((item) => !item.isDev);
  const directPaths = new Set(runtime.map((item) => MODULES + item.listedAs));
  // Past the walk's limit nothing is known of what brings each in: none is shown rather than a part.
  const viaByPath = reachedFrom(installed, runtime, directPaths) ?? new Map<string, Set<string>>();
  const directKeys = new Set(runtime.map((item) => packageKey(item.name, item.version)));
  const byKey = new Map<string, {name: string; version: string; sourceHost: string | null; via: Set<string>}>();
  for (const [path, entry] of Object.entries(installed)) {
    const found = runtimeInstall(path, entry);
    // A package that is also a direct dependency, at the same version, is counted once: as direct.
    if (!found || directPaths.has(path) || directKeys.has(packageKey(found.name, found.version))) {
      continue;
    }
    const key = packageKey(found.name, found.version);
    const known = byKey.get(key) ?? {...found, via: new Set<string>()};
    viaByPath.get(path)?.forEach((name) => known.via.add(name));
    byKey.set(key, known);
  }
  return [...byKey.values()]
    .map(({name, version, sourceHost, via}) => {
      const names = [...via].sort((a, b) => a.localeCompare(b));
      return {name, version, via: names.slice(0, INDIRECT_VIA_MAX), viaCount: names.length, sourceHost};
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}

/** Name and version as one key, the name case-insensitive. */
export function packageKey(name: string, version: string): string {
  return `${name.toLowerCase()}@${version}`;
}

/**
 * An installed package the app runs: under a `node_modules` folder, with a version, not a link, and not one the
 * lockfile marks `dev` or `devOptional` (an `optional` one runs). Its name is the entry's own (an alias installs a
 * package under another folder name), else the folder's; [157] with the host it was downloaded from when not the registry. Null for anything else, and for a name or version that could
 * never be checked.
 */
function runtimeInstall(path: string, entry: unknown): {name: string; version: string; sourceHost: string | null} | null {
  const at = path.lastIndexOf(MODULES);
  if (at === -1 || !isPlainObject(entry) || entry.link === true || entry.dev === true || entry.devOptional === true) {
    return null;
  }
  const name = typeof entry.name === 'string' ? entry.name : path.slice(at + MODULES.length);
  const version = entry.version;
  if (typeof version !== 'string' || !version || version.length > DEPENDENCY_VERSION_MAX_LENGTH || WHITESPACE_OR_CONTROL.test(version) || !isNpmPackageName(name)) {
    return null;
  }
  return {name, version, sourceHost: sourceHostOf(entry.resolved)};
}

/**
 * The lockfile's folders as a tree, read once: the packages installed in each folder's node_modules, by the name they
 * are installed under ('' is the project's own folder), and how many node_modules deep each path is.
 */
type Tree = {inFolder: Map<string, Map<string, string>>; depthOf: Map<string, number>; parentOf: Map<string, string>};

function treeOf(installed: Installed): Tree {
  const tree: Tree = {inFolder: new Map(), depthOf: new Map(), parentOf: new Map()};
  for (const path of Object.keys(installed)) {
    const at = path.lastIndexOf(MODULES);
    if (at === -1) {
      continue;
    }
    const folder = at === 0 ? '' : path.slice(0, at - 1);
    const names = tree.inFolder.get(folder) ?? new Map<string, string>();
    tree.inFolder.set(folder, names.set(path.slice(at + MODULES.length), path));
    tree.depthOf.set(path, path.split(MODULES).length - 1);
  }
  return tree;
}

/**
 * For each installed path, the direct runtime dependencies whose tree reaches it. A walk stops at another direct
 * dependency (what that one needs, it brings in itself) and at a path nested deeper than INDIRECT_NESTING_MAX. Null past
 * INDIRECT_WALK_MAX_STEPS folders looked in.
 */
function reachedFrom(installed: Installed, roots: DirectInstall[], directPaths: Set<string>): Map<string, Set<string>> | null {
  const tree = treeOf(installed);
  const viaByPath = new Map<string, Set<string>>();
  const walk = {steps: 0};
  for (const root of roots) {
    const start = MODULES + root.listedAs;
    const seen = new Set<string>([start]);
    const queue = [start];
    while (queue.length > 0) {
      const path = queue.pop()!;
      const from = followLink(installed, path);
      for (const needed of neededNames(installed[from])) {
        const target = resolve(tree, from, needed, walk);
        if (walk.steps > INDIRECT_WALK_MAX_STEPS) {
          return null;
        }
        if (target !== null && !seen.has(target) && !directPaths.has(target) && tree.depthOf.get(target)! <= INDIRECT_NESTING_MAX) {
          seen.add(target);
          queue.push(target);
          viaByPath.set(target, (viaByPath.get(target) ?? new Set<string>()).add(root.name));
        }
      }
    }
  }
  return viaByPath;
}

/** A workspace link (`"link": true`) stands for the folder it resolves to; any other path stands for itself. */
function followLink(installed: Installed, path: string): string {
  const entry = installed[path];
  return isPlainObject(entry) && entry.link === true && typeof entry.resolved === 'string' ? entry.resolved : path;
}

function neededNames(entry: unknown): string[] {
  if (!isPlainObject(entry)) {
    return [];
  }
  return NEEDS.flatMap((key) => (isPlainObject(entry[key]) ? Object.keys(entry[key]) : []));
}

/**
 * Where Node finds `name` from the folder `from`: its own node_modules, then each enclosing one, up to the project's.
 * Each folder looked in is a step of the walk, and none builds a path: the tree is looked up.
 */
function resolve(tree: Tree, from: string, name: string, walk: {steps: number}): string | null {
  for (let folder: string | null = from; folder !== null && ++walk.steps <= INDIRECT_WALK_MAX_STEPS; folder = enclosing(tree, folder)) {
    const found = tree.inFolder.get(folder)?.get(name);
    if (found !== undefined) {
      return found;
    }
  }
  return null;
}

/** The folder whose node_modules holds `folder` ('' for a top-level one); null for the project's own. Worked out once per folder. */
function enclosing(tree: Tree, folder: string): string | null {
  if (folder === '') {
    return null;
  }
  let parent = tree.parentOf.get(folder);
  if (parent === undefined) {
    const at = folder.lastIndexOf(NESTED_MODULES);
    parent = at === -1 ? '' : folder.slice(0, at);
    tree.parentOf.set(folder, parent);
  }
  return parent;
}
