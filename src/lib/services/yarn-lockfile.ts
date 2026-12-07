import {FAILSAFE_SCHEMA, load, YAMLException} from 'js-yaml';
import {LOCAL_VERSION_PREFIXES, MANIFEST_FILE, UNREAD_IMPORTERS_MAX} from '@/lib/constants';
import type {ImportedPackage} from './dependency-import';
import {dependencyName, dependencyVersion} from './dependencies';
import {ValidationError} from './errors';
import {indirectFromGraph, type GraphDirect, type GraphPackage, type LockfileGraph} from './lockfile-graph';
import type {IndirectPackage} from './lockfile-tree';
import {sourceHostOf} from './package-origin';
import {isNpmPackageName} from './package-sources';
import {isPlainObject} from './validation';

/**
 * [133] yarn's lockfile, yarn.lock, in both formats: classic (yarn 1, "# yarn lockfile v1", a simple text format read
 * here) and Berry (yarn 2 and later, YAML with `__metadata`, read with js-yaml). A yarn.lock keys each package by the
 * ranges asked for it, and does not say which packages the project lists itself or which are dev-only: package.json
 * does, so both are read together. The indirect runtime packages are walked from the direct runtime dependencies
 * (`lockfile-graph.ts`). Workspaces: the root project is read; the others are listed as not read. A `patch:`,
 * `portal:`, `link:`, `file:` or `workspace:` dependency is kept as written, so it shows as not checkable. A file that
 * is not one of these formats, or names a package it does not describe, is refused whole.
 */

export type YarnRead = {packages: ImportedPackage[]; indirect: IndirectPackage[]; unreadImporters: string[]};

const FILE = MANIFEST_FILE.yarnLockfile;
const CLASSIC_HEADER = /^# yarn lockfile v1\s*$/m;
const BERRY_METADATA = /^__metadata:\s*$/m;
const BERRY_METADATA_KEY = '__metadata';
const FORMAT_CLASSIC = '1';
/** The root project's lists in package.json, least important first: a runtime dependency wins over a dev one. */
const SECTIONS = [
  {key: 'devDependencies', isDev: true},
  {key: 'optionalDependencies', isDev: false},
  {key: 'dependencies', isDev: false},
] as const;
const DEPENDENCIES = 'dependencies';
const OPTIONAL_DEPENDENCIES = 'optionalDependencies';
/** Berry's protocol for a registry package, and the one it writes for a workspace. */
const NPM_PROTOCOL = 'npm:';
const WORKSPACE_PROTOCOL = 'workspace:';
const ROOT_WORKSPACE = '.';
const PATCH_PROTOCOL = 'patch:';
const PROTOCOL = /^[a-z]+:/;
const DESCRIPTOR_SEPARATOR = ', ';
const VERSION_KEY = 'version';
const RESOLVED_KEY = 'resolved';
/** The failsafe schema reads every YAML value as text, `true` included. */
const YAML_TRUE = 'true';

/** `id`: the entry's first descriptor, its one key in the graph however many ranges ask for it. */
/** [157] `origin`: where the package was downloaded from (classic's `resolved`, Berry's resolution after the name). */
type Entry = {id: string; version: string; resolution: string | null; origin: string | null; needs: Record<string, string>; optional: Set<string>};
type Lockfile = {format: string; entries: Map<string, Entry>; fail: (problem: string) => ValidationError};

/** Whether a package file's text is a yarn.lock (classic or Berry). */
export function isYarnLockfile(text: string): boolean {
  return CLASSIC_HEADER.test(text) || BERRY_METADATA.test(text);
}

/** The direct dependencies, indirect runtime packages and unread workspaces of a yarn.lock, with the project's package.json. */
export function readYarnLockfile(text: string, packageJsonText: string | null): YarnRead {
  if (packageJsonText === null) {
    throw new ValidationError(`A ${FILE} does not say which packages the project lists or which are dev-only: send it with package.json`);
  }
  const packageJson = parsePackageJson(packageJsonText);
  const isClassic = CLASSIC_HEADER.test(text);
  const lockfile = isClassic ? readClassic(text) : readBerry(text);
  const workspaces = isClassic ? classicWorkspaces(packageJson) : berryWorkspaces(lockfile);
  const direct = directDependencies(packageJson, lockfile, isClassic, workspaces.length > 0);
  return {
    packages: packagesOf(direct),
    indirect: indirectFromGraph(direct, graphOf(lockfile, isClassic)),
    unreadImporters: workspaces.sort().slice(0, UNREAD_IMPORTERS_MAX),
  };
}

function parsePackageJson(text: string): Record<string, unknown> {
  try {
    const file: unknown = JSON.parse(text);
    if (isPlainObject(file)) {
      return file;
    }
  } catch {
    // Refused below, with the same words.
  }
  throw new ValidationError(`The package.json sent with ${FILE} is not a JSON object`);
}

/**
 * Classic yarn.lock: blocks of `descriptor[, descriptor…]:` at the left margin, each with indented `key value` lines,
 * and `dependencies:` / `optionalDependencies:` lists one level deeper. Values may be quoted.
 */
function readClassic(text: string): Lockfile {
  const fail = (problem: string) => new ValidationError(`${FILE} (format ${FORMAT_CLASSIC}) ${problem}`);
  const entries = new Map<string, Entry>();
  let current: Entry | null = null;
  let section: string | null = null;
  text.split(/\r?\n/).forEach((line, index) => {
    if (line.trim() === '' || line.startsWith('#')) {
      return;
    }
    const indent = line.length - line.trimStart().length;
    const content = line.trim();
    const where = `at line ${index + 1}`;
    if (indent === 0) {
      if (!content.endsWith(':')) {
        throw fail(`could not be read ${where}: a package should end with ":"`);
      }
      const descriptors = tokens(content.slice(0, -1), DESCRIPTOR_SEPARATOR, fail, where);
      if (descriptors.length === 0 || descriptors.some((descriptor) => descriptor === '')) {
        throw fail(`could not be read ${where}: a package has no name`);
      }
      current = {id: descriptors[0] ?? '', version: '', resolution: null, origin: null, needs: {}, optional: new Set()};
      for (const descriptor of descriptors) {
        if (entries.has(descriptor)) {
          throw fail(`lists ${descriptor} twice`);
        }
        entries.set(descriptor, current);
      }
      section = null;
      return;
    }
    if (current === null) {
      throw fail(`could not be read ${where}: an indented line comes before any package`);
    }
    const entry: Entry = current;
    if (indent === 2) {
      section = content.endsWith(':') ? content.slice(0, -1) : null;
      if (section === null) {
        const [key, value] = tokens(content, ' ', fail, where);
        if (key === VERSION_KEY) {
          entry.version = value ?? '';
        }
        if (key === RESOLVED_KEY) {
          entry.origin = value ?? null;
        }
      }
      return;
    }
    if (indent === 4 && (section === DEPENDENCIES || section === OPTIONAL_DEPENDENCIES)) {
      const [name, range] = tokens(content, ' ', fail, where);
      if (range === undefined) {
        throw fail(`could not be read ${where}: "${name}" has no range`);
      }
      entry.needs[name] = range;
      if (section === OPTIONAL_DEPENDENCIES) {
        entry.optional.add(name);
      }
      return;
    }
    if (indent !== 4) {
      throw fail(`could not be read ${where}: unexpected indentation`);
    }
  });
  for (const [descriptor, entry] of entries) {
    if (entry.version === '') {
      throw fail(`gives no version for ${descriptor}`);
    }
  }
  return {format: FORMAT_CLASSIC, entries, fail};
}

/** A line's values: each quoted ("…", JSON escapes) or bare, joined by `separator`. */
function tokens(text: string, separator: string, fail: (problem: string) => ValidationError, where: string): string[] {
  const found: string[] = [];
  let rest = text;
  while (rest !== '') {
    if (rest.startsWith('"')) {
      const end = closingQuote(rest);
      if (end === -1) {
        throw fail(`could not be read ${where}: a quote is not closed`);
      }
      try {
        found.push(JSON.parse(rest.slice(0, end + 1)) as string);
      } catch {
        throw fail(`could not be read ${where}: a quoted value is not valid`);
      }
      rest = rest.slice(end + 1);
    } else {
      const end = rest.indexOf(separator);
      found.push(end === -1 ? rest : rest.slice(0, end));
      rest = end === -1 ? '' : rest.slice(end);
    }
    if (rest.startsWith(separator)) {
      rest = rest.slice(separator.length);
    } else if (rest !== '') {
      throw fail(`could not be read ${where}: values should be separated by "${separator.trim() || 'a space'}"`);
    }
  }
  return found;
}

function closingQuote(text: string): number {
  for (let i = 1; i < text.length; i++) {
    if (text[i] === '\\') {
      i++;
    } else if (text[i] === '"') {
      return i;
    }
  }
  return -1;
}

/** Berry yarn.lock: YAML, one key per package (its descriptors joined by ", "), with version, resolution and dependencies. */
function readBerry(text: string): Lockfile {
  let file: unknown;
  const formatLine = /^\s+version:\s*['"]?(\d+)/m.exec(text.slice(text.search(BERRY_METADATA)));
  const known = formatLine?.[1] ?? 'unknown';
  try {
    file = load(text, {schema: FAILSAFE_SCHEMA});
  } catch (error: unknown) {
    const where = error instanceof YAMLException && error.mark ? ` at line ${error.mark.line + 1}` : '';
    const why = error instanceof YAMLException ? error.reason : 'it is not YAML';
    throw new ValidationError(`${FILE} (format ${known}) could not be read${where}: ${why}`);
  }
  const metadata = isPlainObject(file) ? file[BERRY_METADATA_KEY] : undefined;
  if (!isPlainObject(file) || !isPlainObject(metadata) || typeof metadata.version !== 'string') {
    throw new ValidationError(`This is not a ${FILE}: it has no __metadata version`);
  }
  const format = metadata.version;
  const fail = (problem: string) => new ValidationError(`${FILE} (format ${format}) ${problem}`);
  const entries = new Map<string, Entry>();
  for (const [key, value] of Object.entries(file)) {
    if (key === BERRY_METADATA_KEY) {
      continue;
    }
    if (!isPlainObject(value) || typeof value.version !== 'string' || typeof value.resolution !== 'string') {
      throw fail(`describes ${key} in a shape it cannot read`);
    }
    const needs = value.dependencies ?? {};
    if (!isPlainObject(needs) || Object.values(needs).some((range) => typeof range !== 'string')) {
      throw fail(`gives a dependency of ${key} with no range`);
    }
    const meta = value.dependenciesMeta ?? {};
    if (!isPlainObject(meta)) {
      throw fail(`describes the dependencies of ${key} in a shape it cannot read`);
    }
    const optional = new Set(Object.keys(meta).filter((name) => isPlainObject(meta[name]) && meta[name].optional === YAML_TRUE));
    const descriptors = key.split(DESCRIPTOR_SEPARATOR).map((descriptor) => descriptor.trim());
    const origin = value.resolution.slice(value.resolution.indexOf('@', value.resolution.startsWith('@') ? 1 : 0) + 1);
    const entry: Entry = {id: descriptors[0], version: value.version, resolution: value.resolution, origin, needs: needs as Record<string, string>, optional};
    for (const descriptor of descriptors) {
      if (entries.has(descriptor)) {
        throw fail(`lists ${descriptor} twice`);
      }
      entries.set(descriptor, entry);
    }
  }
  return {format, entries, fail};
}

/** Classic yarn reads workspaces from package.json (`workspaces`, or `workspaces.packages`): their folders are listed as not read. */
function classicWorkspaces(packageJson: Record<string, unknown>): string[] {
  const field = isPlainObject(packageJson.workspaces) ? packageJson.workspaces.packages : packageJson.workspaces;
  return Array.isArray(field) ? field.filter((item): item is string => typeof item === 'string') : [];
}

/** Berry lists each workspace as `name@workspace:<folder>`; every one but the root (".") is listed as not read. */
function berryWorkspaces(lockfile: Lockfile): string[] {
  const folders = new Set<string>();
  for (const entry of lockfile.entries.values()) {
    const at = entry.resolution?.indexOf(`@${WORKSPACE_PROTOCOL}`) ?? -1;
    if (at > 0) {
      const folder = entry.resolution!.slice(at + 1 + WORKSPACE_PROTOCOL.length);
      if (folder !== ROOT_WORKSPACE) {
        folders.add(folder);
      }
    }
  }
  return [...folders];
}

/**
 * package.json's lists, each dependency found in the lockfile by the range it asks for. A classic workspace's own
 * package is not in yarn.lock: with workspaces, a dependency it lacks is kept as a local one (not checkable).
 */
function directDependencies(packageJson: Record<string, unknown>, lockfile: Lockfile, isClassic: boolean, hasWorkspaces: boolean): (GraphDirect & {section: string})[] {
  return SECTIONS.flatMap(({key, isDev}) => {
    const section = packageJson[key];
    if (section === undefined) {
      return [];
    }
    if (!isPlainObject(section) || Object.values(section).some((range) => typeof range !== 'string')) {
      throw new ValidationError(`"${key}" in package.json must map package names to versions`);
    }
    return Object.entries(section as Record<string, string>).map(([listedAs, range]) => {
      const resolved = resolve(listedAs, range, lockfile, isClassic);
      if (resolved.key !== null && !lockfile.entries.has(resolved.key)) {
        if (isClassic && hasWorkspaces) {
          return {name: listedAs, version: `${WORKSPACE_PROTOCOL}${range}`, key: null, isDev, section: key};
        }
        throw lockfile.fail(`does not list ${listedAs}@${range}, which package.json asks for`);
      }
      return {...resolved, isDev, section: key};
    });
  });
}

/**
 * A dependency as package.json or a package entry asks for it: its real name and installed version from the lockfile,
 * and its key there. A local one (`link:`, `file:`, `portal:`, `workspace:`) and a direct `patch:` are kept as written
 * (key null: not followed). Berry keys a registry range with `npm:`, which older files leave out of the range itself.
 */
function resolve(listedAs: string, range: string, lockfile: Lockfile, isClassic: boolean, isDirect = true): GraphPackage {
  const isPatch = range.startsWith(PATCH_PROTOCOL);
  if (LOCAL_VERSION_PREFIXES.some((prefix) => range.startsWith(prefix)) && !(isPatch && !isDirect)) {
    return {name: listedAs, version: range, key: null};
  }
  const asWritten = `${listedAs}@${range}`;
  const descriptor = isClassic || PROTOCOL.test(range) || lockfile.entries.has(asWritten) ? asWritten : `${listedAs}@${NPM_PROTOCOL}${range}`;
  const entry = lockfile.entries.get(descriptor);
  // A workspace that a plain range resolves to (Berry files it beside its workspace: descriptor) is local: not checkable.
  const workspace = entry?.resolution?.indexOf(`@${WORKSPACE_PROTOCOL}`) ?? -1;
  if (entry && workspace > 0) {
    return {name: listedAs, version: entry.resolution!.slice(workspace + 1), key: null};
  }
  // One key per entry, so a package asked for with several ranges is one package in the graph (and a direct one stops a walk).
  return {name: realName(listedAs, range, entry), version: entry?.version ?? range, key: entry?.id ?? descriptor, sourceHost: sourceHostOf(entry?.origin)};
}

/** An alias (`npm:quill-forms@^3.9.0`) installs another package: its name; in Berry, the name the resolution gives. */
function realName(listedAs: string, range: string, entry: Entry | undefined): string {
  const named = entry?.resolution ?? (range.startsWith(NPM_PROTOCOL) ? range.slice(NPM_PROTOCOL.length) : null);
  if (!named) {
    return listedAs;
  }
  const at = named.indexOf('@', named.startsWith('@') ? 1 : 0);
  const name = at > 0 ? named.slice(0, at) : '';
  return isNpmPackageName(name) ? name : listedAs;
}

/** Each direct dependency once, under its real name, as its last list has it; the same name twice in one list is refused. */
function packagesOf(direct: (GraphDirect & {section: string})[]): ImportedPackage[] {
  const packages = new Map<string, ImportedPackage>();
  const seen = new Set<string>();
  for (const item of direct) {
    const name = dependencyName(item.name);
    const listKey = `${item.section}:${name.toLowerCase()}`;
    if (seen.has(listKey)) {
      throw new ValidationError(`"${name}" is listed more than once in package.json`);
    }
    seen.add(listKey);
    packages.set(name.toLowerCase(), {name, currentVersion: dependencyVersion(item.version, `version of ${name}`), isDev: item.isDev, sourceHost: item.sourceHost ?? null});
  }
  return [...packages.values()];
}

/** yarn's graph: each package entry's dependencies (optional ones may be missing: another platform's). */
function graphOf(lockfile: Lockfile, isClassic: boolean): LockfileGraph {
  return {
    has: (key) => lockfile.entries.has(key),
    needs: (key) => {
      const entry = lockfile.entries.get(key);
      return Object.entries(entry?.needs ?? {}).map(([name, range]) => ({
        target: resolve(name, range, lockfile, isClassic, false),
        isOptional: entry!.optional.has(name),
      }));
    },
    fail: lockfile.fail,
  };
}
