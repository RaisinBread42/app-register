import {FAILSAFE_SCHEMA, load, YAMLException} from 'js-yaml';
import {
  LOCAL_VERSION_PREFIXES,
  MANIFEST_FILE,
  PNPM_LOCKFILE_FORMATS,
  PNPM_ROOT_IMPORTER,
  UNREAD_IMPORTERS_MAX,
} from '@/lib/constants';
import type {ImportedPackage} from './dependency-import';
import {dependencyName, dependencyVersion} from './dependencies';
import {ValidationError} from './errors';
import {indirectFromGraph, type GraphPackage, type LockfileGraph} from './lockfile-graph';
import type {IndirectPackage} from './lockfile-tree';
import {sourceHostOf} from './package-origin';
import {isNpmPackageName} from './package-sources';
import {isPlainObject} from './validation';

/**
 * [132] pnpm's lockfile, pnpm-lock.yaml, in format 6 (pnpm 8) or 9 (pnpm 9 and 10). The root project (importer ".")
 * gives the direct dependencies with their installed versions; the dependency graph (`snapshots` in 9, `packages` in 6)
 * gives the indirect runtime packages, found by walking from the direct runtime dependencies only, so nothing that
 * only dev tools need is kept. The other projects of a workspace are listed as not read. A file that is not one of
 * these formats, or that names a package it does not describe, is refused whole: a part of it would read as removals.
 * Pure, so the deploy action's copy (`.github/actions/deploy-report/deploy-report.mjs`) is tested against it.
 */

export type PnpmRead = {packages: ImportedPackage[]; indirect: IndirectPackage[]; unreadImporters: string[]};

const DEPENDENCIES = 'dependencies';
const OPTIONAL_DEPENDENCIES = 'optionalDependencies';
/** The root project's lists, least important first, as for package.json: a runtime dependency wins over a dev one. */
const SECTIONS = [
  {key: 'devDependencies', isDev: true},
  {key: OPTIONAL_DEPENDENCIES, isDev: false},
  {key: DEPENDENCIES, isDev: false},
] as const;
/** What a package needs at run time, in the graph: pnpm lists resolved peers among its dependencies. */
const NEEDS = [DEPENDENCIES, OPTIONAL_DEPENDENCIES] as const;
/** Format 6 keys a registry package `/name@version`. */
const V6_KEY_PREFIX = '/';
const PEERS_START = '(';
const LOCKFILE_VERSION_LINE = /^lockfileVersion:\s*['"]?([^'"\s]+)/m;
const FILE = MANIFEST_FILE.pnpmLockfile;

type Graph = Record<string, unknown>;
/** One dependency as the lockfile names it: its real name, its version without the peer suffix, and its graph key (null for a local folder). */
type Resolved = GraphPackage;
type Direct = Resolved & {listedAs: string; section: string; isDev: boolean};

/** Whether a package file's text is a pnpm lockfile rather than JSON: its first setting is the lockfile format. */
export function isPnpmLockfile(text: string): boolean {
  return LOCKFILE_VERSION_LINE.test(text) && !text.trimStart().startsWith('{');
}

/** The direct dependencies, indirect runtime packages and unread workspace projects of a pnpm-lock.yaml. */
export function readPnpmLockfile(text: string): PnpmRead {
  const file = parse(text);
  const format = String(file.lockfileVersion);
  if (!(PNPM_LOCKFILE_FORMATS as readonly string[]).includes(format)) {
    throw new ValidationError(`${FILE} format ${format} is not supported: send one written by pnpm 8 or newer (format 6 or 9)`);
  }
  const fail = (problem: string) => new ValidationError(`${FILE} (format ${format}) ${problem}`);
  const isV6 = format.startsWith('6');
  const importers = file.importers;
  const root = isPlainObject(importers) ? importers[PNPM_ROOT_IMPORTER] : isV6 ? file : undefined;
  if (!isPlainObject(root)) {
    throw fail(`has no root project ("${PNPM_ROOT_IMPORTER}")`);
  }
  const graph = isV6 ? file.packages : file.snapshots;
  if (graph !== undefined && !isPlainObject(graph)) {
    throw fail(`has a ${isV6 ? 'packages' : 'snapshots'} section that is not a list of packages`);
  }
  const lockfile = {isV6, graph: (graph ?? {}) as Graph, fail};

  const direct = directDependencies(root, lockfile);
  const unreadImporters = isPlainObject(importers)
    ? Object.keys(importers)
        .filter((path) => path !== PNPM_ROOT_IMPORTER)
        .sort()
        .slice(0, UNREAD_IMPORTERS_MAX)
    : [];
  return {packages: packagesOf(direct), indirect: indirectFromGraph(direct, graphOf(lockfile)), unreadImporters};
}

function parse(text: string): Record<string, unknown> {
  let file: unknown;
  try {
    // Every value is read as text: a version is never turned into a number.
    file = load(text, {schema: FAILSAFE_SCHEMA});
  } catch (error: unknown) {
    const format = LOCKFILE_VERSION_LINE.exec(text)?.[1] ?? 'unknown';
    const where = error instanceof YAMLException && error.mark ? ` at line ${error.mark.line + 1}` : '';
    const why = error instanceof YAMLException ? error.reason : 'it is not YAML';
    throw new ValidationError(`${FILE} (format ${format}) could not be read${where}: ${why}`);
  }
  if (!isPlainObject(file) || file.lockfileVersion === undefined) {
    throw new ValidationError(`This is not a ${FILE}: it has no lockfileVersion`);
  }
  return file;
}

type Lockfile = {isV6: boolean; graph: Graph; fail: (problem: string) => ValidationError};

/** The root project's dependencies, every list, each resolved to its real name and installed version. */
function directDependencies(root: Record<string, unknown>, lockfile: Lockfile): Direct[] {
  return SECTIONS.flatMap(({key, isDev}) => {
    const section = root[key];
    if (section === undefined) {
      return [];
    }
    if (!isPlainObject(section)) {
      throw lockfile.fail(`lists "${key}" in a shape it cannot read`);
    }
    return Object.entries(section).map(([listedAs, entry]) => {
      const version = isPlainObject(entry) ? entry.version : undefined;
      if (typeof version !== 'string' || version === '') {
        throw lockfile.fail(`gives no version for "${listedAs}" in "${key}"`);
      }
      const resolved = resolve(listedAs, version, lockfile.isV6);
      if (resolved.key !== null && !Object.hasOwn(lockfile.graph, resolved.key)) {
        throw lockfile.fail(`lists ${resolved.name}@${resolved.version} but does not describe it`);
      }
      return {...resolved, listedAs, section: key, isDev};
    });
  });
}

/** Each direct dependency once, under its real name, as its last list has it; the same name twice in one list is refused. */
function packagesOf(direct: Direct[]): ImportedPackage[] {
  const packages = new Map<string, ImportedPackage>();
  const seen = new Set<string>();
  for (const item of direct) {
    const name = dependencyName(item.name);
    const listKey = `${item.section}:${name.toLowerCase()}`;
    if (seen.has(listKey)) {
      throw new ValidationError(`"${name}" is listed more than once in ${FILE}`);
    }
    seen.add(listKey);
    packages.set(name.toLowerCase(), {name, currentVersion: dependencyVersion(item.version, `version of ${name}`), isDev: item.isDev, sourceHost: item.sourceHost ?? null});
  }
  return [...packages.values()];
}

/**
 * A dependency as written beside its name: `1.2.3`, `1.2.3(react@19.0.0)` (the peers it was resolved with), an alias
 * `quill-forms@3.9.1`, in format 6 `/quill-forms@3.9.1`, or a local `link:` / `file:` folder (no graph key). Its key
 * in the graph is `name@written` (format 9) or `/name@written` (format 6), or what is written when that names the package.
 * [157] A tarball or git dependency is written as its URL, which gives the host it came from.
 */
function resolve(listedAs: string, written: string, isV6: boolean): Resolved {
  if (LOCAL_VERSION_PREFIXES.some((prefix) => written.startsWith(prefix))) {
    return {name: listedAs, version: written, key: null};
  }
  const full = isV6 && written.startsWith(V6_KEY_PREFIX) ? written.slice(V6_KEY_PREFIX.length) : written;
  const base = full.split(PEERS_START)[0];
  // `name@version` names the package (an alias); a scoped name starts with "@", so the next "@" ends it. A URL holding
  // an "@" (a scoped tarball path, git@host) names none: what comes before its "@" is no package name.
  const at = base.indexOf('@', base.startsWith('@') ? 1 : 0);
  const isNamed = at > 0 && isNpmPackageName(base.slice(0, at));
  const name = isNamed ? base.slice(0, at) : listedAs;
  const version = isNamed ? base.slice(at + 1) : base;
  const isRegistry = /^\d/.test(version);
  // Format 6 keys a package from elsewhere (a git host, a tarball) by what is written, with no slash or name.
  const key = isV6 ? (isRegistry || isNamed ? `${V6_KEY_PREFIX}${name}@${isNamed ? full.slice(at + 1) : full}` : written) : isNamed ? full : `${listedAs}@${full}`;
  return {name, version, key, sourceHost: sourceHostOf(version)};
}

/** pnpm's graph: each package's dependencies and optional dependencies, as written beside their names. */
function graphOf(lockfile: Lockfile): LockfileGraph {
  return {
    has: (key) => Object.hasOwn(lockfile.graph, key),
    needs: (key) => {
      const entry = Object.hasOwn(lockfile.graph, key) ? lockfile.graph[key] : undefined;
      return NEEDS.flatMap((need) =>
        Object.entries(isPlainObject(entry) && isPlainObject(entry[need]) ? entry[need] : {}).map(([listedAs, written]) => {
          if (typeof written !== 'string') {
            throw lockfile.fail(`gives no version for "${listedAs}"`);
          }
          return {target: resolve(listedAs, written, lockfile.isV6), isOptional: need === OPTIONAL_DEPENDENCIES};
        }),
      );
    },
    fail: lockfile.fail,
  };
}
