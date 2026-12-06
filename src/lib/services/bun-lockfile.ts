import {LOCAL_VERSION_PREFIXES, MANIFEST_FILE, UNREAD_IMPORTERS_MAX} from '@/lib/constants';
import type {ImportedPackage} from './dependency-import';
import {dependencyName, dependencyVersion} from './dependencies';
import {ValidationError} from './errors';
import {indirectFromGraph, type GraphDirect, type GraphPackage, type LockfileGraph} from './lockfile-graph';
import type {IndirectPackage} from './lockfile-tree';
import {isNpmPackageName} from './package-sources';
import {isPlainObject} from './validation';

/**
 * [134] Bun's text lockfile, bun.lock (Bun 1.2 and later): JSON that allows trailing commas. `workspaces[""]` is the
 * root project, with its dependency lists; `packages` maps each install path (`next`, `next/postcss` for a copy nested
 * under next) to `[resolution, …]` with one object, `info`, that lists what it needs (its place depends on the kind). A name is found the way
 * Node finds it: from the folder that needs it, then each enclosing one, then the top. The other workspaces are listed
 * as not read; a `link:`, `file:` or `workspace:` package is not checkable. Bun's binary bun.lockb is never read.
 * A file that is not this format, or names a package it does not describe, is refused whole.
 */

export type BunRead = {packages: ImportedPackage[]; indirect: IndirectPackage[]; unreadImporters: string[]};

const FILE = MANIFEST_FILE.bunLockfile;
const BUN_LOCK_START = /^\s*\{\s*"lockfileVersion"\s*:\s*\d+\s*,(?:\s*"configVersion"\s*:\s*\d+\s*,)?\s*"workspaces"\s*:/;
const BUN_BINARY_START = /^#!\/usr\/bin\/env bun\s*\n\s*bun-lockfile-format/;
const ROOT_WORKSPACE = '';
const SECTIONS = [
  {key: 'devDependencies', isDev: true},
  {key: 'optionalDependencies', isDev: false},
  {key: 'dependencies', isDev: false},
] as const;
const DEPENDENCIES = 'dependencies';
const OPTIONAL_DEPENDENCIES = 'optionalDependencies';
/** Bun installs peers, as npm 7+ does; one it could not install is simply not there. */
const PEER_DEPENDENCIES = 'peerDependencies';
const PATH_SEPARATOR = '/';
const SCOPE_START = '@';
/** How far past a comma to look for the bracket that makes it trailing (Bun writes a newline and some spaces). */
const TRAILING_COMMA_LOOKAHEAD = 256;

type Entry = {resolution: string; info: Record<string, unknown>};
type Lockfile = {format: string; packages: Map<string, Entry>; fail: (problem: string) => ValidationError};

/** Whether a package file's text is a bun.lock. */
export function isBunLockfile(text: string): boolean {
  return BUN_LOCK_START.test(text);
}

/** Whether it is Bun's binary lockfile, which is refused with how to make bun.lock instead. */
export function isBunBinaryLockfile(text: string): boolean {
  return BUN_BINARY_START.test(text);
}


/** The direct dependencies, indirect runtime packages and unread workspaces of a bun.lock. */
export function readBunLockfile(text: string): BunRead {
  const file = parseLenientJson(text);
  const format = String(file.lockfileVersion);
  const fail = (problem: string) => new ValidationError(`${FILE} (format ${format}) ${problem}`);
  const workspaces = file.workspaces;
  const root = isPlainObject(workspaces) ? workspaces[ROOT_WORKSPACE] : undefined;
  if (!isPlainObject(workspaces) || !isPlainObject(root)) {
    throw fail('has no root workspace ("")');
  }
  const lockfile: Lockfile = {format, packages: readPackageMap(file.packages, fail), fail};
  const direct = SECTIONS.flatMap(({key, isDev}) => {
    const section = root[key];
    if (section === undefined) {
      return [];
    }
    if (!isPlainObject(section) || Object.values(section).some((range) => typeof range !== 'string')) {
      throw fail(`lists "${key}" in a shape it cannot read`);
    }
    return Object.entries(section as Record<string, string>).map(([listedAs, range]) => {
      const found = resolve(listedAs, ROOT_WORKSPACE, lockfile);
      // A local range Bun did not list is kept as written; one it listed shows where it resolved (workspace:packages/api).
      const isLocal = LOCAL_VERSION_PREFIXES.some((prefix) => range.startsWith(prefix));
      const resolved = found.key !== null && !lockfile.packages.has(found.key) && isLocal ? {name: listedAs, version: range, key: null} : found;
      if (resolved.key !== null && !lockfile.packages.has(resolved.key)) {
        throw fail(`does not list ${listedAs}, which the root workspace asks for`);
      }
      return {...resolved, isDev, section: key};
    });
  });
  return {
    packages: packagesOf(direct),
    indirect: indirectFromGraph(direct, graphOf(lockfile)),
    unreadImporters: Object.keys(workspaces)
      .filter((path) => path !== ROOT_WORKSPACE)
      .sort()
      .slice(0, UNREAD_IMPORTERS_MAX),
  };
}

/**
 * JSON with trailing commas, as Bun writes it (and `//` or block comments, which JSONC allows): commas before a closing
 * bracket and comments outside strings are dropped, then the text is read as JSON.
 */
function parseLenientJson(text: string): Record<string, unknown> {
  const out = outsideStrings(outsideStrings(text, dropComment), dropTrailingComma);
  let file: unknown;
  try {
    file = JSON.parse(out);
  } catch (error: unknown) {
    const format = /"lockfileVersion"\s*:\s*(\d+)/.exec(text)?.[1] ?? 'unknown';
    throw new ValidationError(`${FILE} (format ${format}) could not be read: ${error instanceof Error ? error.message : 'it is not JSON'}`);
  }
  if (!isPlainObject(file)) {
    throw new ValidationError(`This is not a ${FILE}: it is not a JSON object`);
  }
  return file;
}

/** `text` with `drop` applied wherever a string does not start: it answers how many characters to skip, 0 to keep one. */
function outsideStrings(text: string, drop: (text: string, at: number) => number): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    if (text[i] === '"') {
      const end = stringEnd(text, i);
      out += text.slice(i, end);
      i = end;
      continue;
    }
    const skip = drop(text, i);
    if (skip > 0) {
      i += skip;
    } else {
      out += text[i];
      i++;
    }
  }
  return out;
}

/** A `//` comment to the end of its line, or a block comment. */
function dropComment(text: string, at: number): number {
  if (text.startsWith('//', at)) {
    const end = text.indexOf('\n', at);
    return (end === -1 ? text.length : end) - at;
  }
  if (text.startsWith('/*', at)) {
    const end = text.indexOf('*/', at + 2);
    return (end === -1 ? text.length : end + 2) - at;
  }
  return 0;
}

/** A comma with only white space before the closing bracket. */
function dropTrailingComma(text: string, at: number): number {
  return text[at] === ',' && /^\s*[}\]]/.test(text.slice(at + 1, at + 1 + TRAILING_COMMA_LOOKAHEAD)) ? 1 : 0;
}

/** Where the string starting at `start` (a quote) ends, just after its closing quote. */
function stringEnd(text: string, start: number): number {
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] === '\\') {
      i++;
    } else if (text[i] === '"') {
      return i + 1;
    }
  }
  return text.length;
}

function readPackageMap(packages: unknown, fail: (problem: string) => ValidationError): Map<string, Entry> {
  if (packages === undefined) {
    return new Map();
  }
  if (!isPlainObject(packages)) {
    throw fail('has a packages section that is not a list of packages');
  }
  return new Map(
    Object.entries(packages).map(([path, value]) => {
      // Where its info is depends on the kind: a registry package [resolution, registry, info, integrity], a git one
      // [resolution, info, tag], a tarball or folder [resolution, info], a workspace or link [resolution] (no info).
      const info = !Array.isArray(value) || value.length < 2 ? undefined : typeof value[1] === 'string' ? value[2] : value[1];
      const isShaped = Array.isArray(value) && typeof value[0] === 'string' && (value.length === 1 || isPlainObject(info));
      if (!isShaped) {
        throw fail(`describes ${path} in a shape it cannot read`);
      }
      return [path, {resolution: value[0] as string, info: (info ?? {}) as Record<string, unknown>}];
    }),
  );
}

/**
 * The package `name` as needed from the install path `from`: under `from`, then each enclosing path, then the top.
 * Its real name and version come from the entry's resolution (`quill-forms@3.9.1`); a `link:`, `file:` or
 * `workspace:` one is local, so not followed (key null).
 */
function resolve(name: string, from: string, lockfile: Lockfile): GraphPackage {
  let base = from;
  for (;;) {
    const key = base === ROOT_WORKSPACE ? name : `${base}${PATH_SEPARATOR}${name}`;
    const entry = lockfile.packages.get(key);
    if (entry) {
      return fromResolution(name, key, entry.resolution);
    }
    if (base === ROOT_WORKSPACE) {
      return {name, version: '', key: name};
    }
    base = enclosing(base);
  }
}

/** The install path one level up: `next/@next/env` → `next`, `a/b` → `a`, `a` → the top. */
function enclosing(path: string): string {
  const parts = path.split(PATH_SEPARATOR);
  const lastIsScoped = parts.length >= 2 && parts[parts.length - 2].startsWith(SCOPE_START);
  return parts.slice(0, parts.length - (lastIsScoped ? 2 : 1)).join(PATH_SEPARATOR);
}

function fromResolution(listedAs: string, key: string, resolution: string): GraphPackage {
  const at = resolution.indexOf('@', resolution.startsWith(SCOPE_START) ? 1 : 0);
  const name = at > 0 ? resolution.slice(0, at) : listedAs;
  const version = at > 0 ? resolution.slice(at + 1) : resolution;
  if (LOCAL_VERSION_PREFIXES.some((prefix) => version.startsWith(prefix))) {
    return {name: isNpmPackageName(name) ? name : listedAs, version, key: null};
  }
  return {name: isNpmPackageName(name) ? name : listedAs, version, key};
}

/** Each direct dependency once, under its real name, as its last list has it; the same name twice in one list is refused. */
function packagesOf(direct: (GraphDirect & {section: string})[]): ImportedPackage[] {
  const packages = new Map<string, ImportedPackage>();
  const seen = new Set<string>();
  for (const item of direct) {
    const name = dependencyName(item.name);
    const listKey = `${item.section}:${name.toLowerCase()}`;
    if (seen.has(listKey)) {
      throw new ValidationError(`"${name}" is listed more than once in ${FILE}`);
    }
    seen.add(listKey);
    packages.set(name.toLowerCase(), {name, currentVersion: dependencyVersion(item.version, `version of ${name}`), isDev: item.isDev});
  }
  return [...packages.values()];
}

/** Bun's graph: each install path's dependencies, optional ones and peers (those two may be missing). */
function graphOf(lockfile: Lockfile): LockfileGraph {
  return {
    has: (key) => lockfile.packages.has(key),
    needs: (key) => {
      const info = lockfile.packages.get(key)?.info ?? {};
      return [DEPENDENCIES, OPTIONAL_DEPENDENCIES, PEER_DEPENDENCIES].flatMap((need) => {
        const listed = info[need];
        if (listed === undefined) {
          return [];
        }
        if (!isPlainObject(listed)) {
          throw lockfile.fail(`describes what ${key} needs in a shape it cannot read`);
        }
        return Object.keys(listed).map((name) => ({target: resolve(name, key, lockfile), isOptional: need !== DEPENDENCIES}));
      });
    },
    fail: lockfile.fail,
  };
}
