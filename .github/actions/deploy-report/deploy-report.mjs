#!/usr/bin/env node
/**
 * [85] App Register deploy report: reads the lock file of the build being deployed (npm's package-lock.json, v2 or
 * newer) and posts its direct runtime dependencies, with their installed versions, to App Register. [130] It also posts
 * the indirect runtime packages (every other package installed that the lockfile does not mark dev or devOptional),
 * each with the direct packages that bring it in, as a separate list App Register accepts as optional. [132] It reads
 * pnpm's pnpm-lock.yaml (format 6 or 9), [133] yarn.lock (classic or Berry, with package.json beside it) and [134]
 * bun.lock the same way, and npm-shrinkwrap.json as package-lock.json,
 * with js-yaml vendored beside it (./vendor). Plain Node, no
 * packages to install. The key is read from the environment and never printed.
 *
 * Environment: APP_REGISTER_URL, APP_REGISTER_DEPLOY_KEY (a deploy key from Settings › API keys), APP_REGISTER_APP_ID,
 * DEPLOY_BUILD_ID, DEPLOY_ENVIRONMENT, DEPLOY_COMMIT, DEPLOY_COMPONENT (default main: which pipeline of the application
 * this is, when several deploy it) and DEPLOY_LOCKFILE (the lockfile's path; when empty, chosen as App Register chooses:
 * package.json's packageManager, else the only lockfile, else the one the last commit changed most recently).
 * The address must be https, so the key never travels in clear; http is accepted for localhost only, for tests.
 */
import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {basename, dirname, join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {FAILSAFE_SCHEMA, load} from './vendor/js-yaml.mjs';

const LOCKFILE_ROOT = '';
const MODULES_PREFIX = 'node_modules/';
/** Runtime dependencies only: dev dependencies are not deployed. */
const RUNTIME_SECTIONS = ['dependencies', 'optionalDependencies'];
const NPM = 'npm';
const NPM_LOCKFILE = 'package-lock.json';
/** [132] pnpm's lockfile, the formats read, the root project of a workspace, and package.json's field naming the tool. */
const PNPM_LOCKFILE = 'pnpm-lock.yaml';
const PNPM_FORMATS = ['6.0', '6.1', '9.0'];
const PNPM_ROOT = '.';
const PACKAGE_JSON = 'package.json';
/** [133] yarn's lockfile: classic (yarn 1) or Berry (yarn 2+, YAML). It needs package.json beside it. */
const YARN_LOCKFILE = 'yarn.lock';
/** [134] npm-shrinkwrap.json reads like package-lock.json and wins over it, as npm does; bun.lock is Bun's text lockfile. */
const NPM_SHRINKWRAP = 'npm-shrinkwrap.json';
const BUN_LOCKFILE = 'bun.lock';
const BUN_BINARY_LOCKFILE = 'bun.lockb';
const BUN_BINARY_ADVICE = 'bun.lockb is binary: run `bun install --save-text-lockfile` to create bun.lock';
const LOCKFILES = [NPM_LOCKFILE, PNPM_LOCKFILE, YARN_LOCKFILE, NPM_SHRINKWRAP, BUN_LOCKFILE];
const PACKAGE_MANAGER_LOCKFILE = {npm: NPM_LOCKFILE, pnpm: PNPM_LOCKFILE, yarn: YARN_LOCKFILE, bun: BUN_LOCKFILE};
/** [132] App Register's longest package name and version. */
const NAME_MAX_LENGTH = 214;
const VERSION_MAX_LENGTH = 256;
/** [132][133] A dependency on a local folder, a workspace or a patched package: no registry knows it, so it is not reported. */
const LOCAL_PREFIXES = ['link:', 'file:', 'portal:', 'patch:', 'workspace:'];
const DEFAULT_COMPONENT = 'main';
const HTTPS = 'https:';
const HTTP = 'http:';
const LOCAL_HOSTS = ['localhost', '127.0.0.1'];
/** [130] What a package needs at run time: its dependencies, optional ones and the peers npm 7+ installs. */
const NEEDS = ['dependencies', 'optionalDependencies', 'peerDependencies'];
const NESTED_MODULES = `/${MODULES_PREFIX}`;
/** [130] App Register's limits: at most this many direct packages stored as bringing one in, packages per list, bytes per report. */
const VIA_MAX = 20;
const MAX_PACKAGES = 5000;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
/** [130] Most folders looked in to work out what brings each package in; past it, none is sent. */
const WALK_MAX_STEPS = 1_000_000;
/** [130] Most node_modules folders a path may nest: a package nested deeper is sent without what brings it in. */
const NESTING_MAX = 32;
const WHITESPACE_OR_CONTROL = /[\s\u0000-\u001f\u007f-\u009f]/;

/** The App Register address, refused unless https (or http to this machine, for tests): the key goes in a header. */
export function registerUrl(url) {
  const parsed = new URL(url);
  const isLocal = parsed.protocol === HTTP && LOCAL_HOSTS.includes(parsed.hostname);
  if (parsed.protocol !== HTTPS && !isLocal) {
    throw new Error('APP_REGISTER_URL must start with https:// so the deploy key is never sent in clear');
  }
  return parsed.href.replace(/\/+$/, '');
}

/** The direct runtime dependencies a package-lock.json lists, each with the version installed. */
export function packagesFromLockfile(text) {
  const lock = JSON.parse(text);
  const installed = lock?.packages;
  const root = installed?.[LOCKFILE_ROOT];
  if (!installed || !root) {
    throw new Error('This package-lock.json has no "packages" section: create it with npm 7 or newer');
  }
  const listed = new Set(RUNTIME_SECTIONS.flatMap((section) => Object.keys(root[section] ?? {})));
  return [...listed].flatMap((listedAs) => {
    const entry = installed[MODULES_PREFIX + listedAs];
    // An optional dependency for another platform is listed but not installed: it is not deployed.
    return entry?.version ? [{ecosystem: NPM, name: entry.name ?? listedAs, version: entry.version}] : [];
  });
}

/**
 * [132] The direct runtime dependencies and indirect runtime packages of a pnpm-lock.yaml (format 6 or 9), read by the
 * same rules as App Register's own reading (src/lib/services/pnpm-lockfile.ts), which a test holds this to: the root
 * project (importer ".") only; the graph walked from the direct runtime dependencies, so nothing only dev tools need is
 * sent; a peer suffix "(react@19.0.0)" is not part of a version; an alias is its real package; a local link: or file:
 * folder is left out. `unreadImporters` names the other projects of a workspace. A file it cannot read is refused whole.
 */
export function readPnpmLockfile(text) {
  let file;
  try {
    file = load(text, {schema: FAILSAFE_SCHEMA});
  } catch (error) {
    throw new Error(`${PNPM_LOCKFILE} could not be read: ${error.reason ?? error.message}`);
  }
  const format = String(file?.lockfileVersion);
  if (!PNPM_FORMATS.includes(format)) {
    throw new Error(`${PNPM_LOCKFILE} format ${format} is not supported: use one written by pnpm 8 or newer (format 6 or 9)`);
  }
  const fail = (problem) => new Error(`${PNPM_LOCKFILE} (format ${format}) ${problem}`);
  const isV6 = format.startsWith('6');
  const importers = isPlain(file.importers) ? file.importers : null;
  const root = importers ? importers[PNPM_ROOT] : isV6 ? file : undefined;
  if (!isPlain(root)) {
    throw fail(`has no root project ("${PNPM_ROOT}")`);
  }
  const graph = (isV6 ? file.packages : file.snapshots) ?? {};
  const lockfile = {isV6, graph, fail};
  const direct = PNPM_SECTIONS.flatMap(({key, isDev}) =>
    pnpmSection(root[key], key, fail).map(([listedAs, entry]) => {
      if (typeof entry?.version !== 'string' || entry.version === '') {
        throw fail(`gives no version for "${listedAs}" in "${key}"`);
      }
      const resolved = resolvePnpm(listedAs, entry.version, isV6);
      if (resolved.key !== null && !Object.hasOwn(graph, resolved.key)) {
        throw fail(`lists ${resolved.name}@${resolved.version} but does not describe it`);
      }
      return {...resolved, section: key, isDev};
    }),
  );
  const unreadImporters = importers ? Object.keys(importers).filter((path) => path !== PNPM_ROOT).sort() : [];
  return {packages: runtimePackages(direct, PNPM_LOCKFILE), indirectPackages: indirectFromGraph(direct, pnpmGraph(lockfile)), unreadImporters};
}

const PNPM_SECTIONS = [
  {key: 'devDependencies', isDev: true},
  {key: 'optionalDependencies', isDev: false},
  {key: 'dependencies', isDev: false},
];

/** A root list as [name, entry] pairs: none when absent; refused whole when it is not a list, or names a package twice. */
function pnpmSection(section, key, fail) {
  if (section === undefined) {
    return [];
  }
  if (!isPlain(section)) {
    throw fail(`lists "${key}" in a shape it cannot read`);
  }
  return Object.entries(section);
}

function isPlain(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A dependency as written: its real name, version without peers, and graph key (null for a local folder). */
function resolvePnpm(listedAs, written, isV6) {
  if (LOCAL_PREFIXES.some((prefix) => written.startsWith(prefix))) {
    return {name: listedAs, version: written, key: null};
  }
  const full = isV6 && written.startsWith('/') ? written.slice(1) : written;
  const base = full.split('(')[0];
  const at = base.indexOf('@', base.startsWith('@') ? 1 : 0);
  const isNamed = at > 0 && isPackageName(base.slice(0, at));
  const name = isNamed ? base.slice(0, at) : listedAs;
  const version = isNamed ? base.slice(at + 1) : base;
  const isRegistry = /^\d/.test(version);
  const key = isV6 ? (isRegistry || isNamed ? `/${name}@${isNamed ? full.slice(at + 1) : full}` : written) : isNamed ? full : `${listedAs}@${full}`;
  return {name, version, key};
}

/** [132] pnpm's graph for `indirectFromGraph`: each package's dependencies and optional dependencies, as written. */
function pnpmGraph(lockfile) {
  return {
    has: (key) => Object.hasOwn(lockfile.graph, key),
    needs: (key) => {
      const entry = Object.hasOwn(lockfile.graph, key) ? lockfile.graph[key] : undefined;
      return ['dependencies', 'optionalDependencies'].flatMap((need) =>
        Object.entries(isPlain(entry?.[need]) ? entry[need] : {}).map(([listedAs, written]) => {
          if (typeof written !== 'string') {
            throw lockfile.fail(`gives no version for "${listedAs}"`);
          }
          return {target: resolvePnpm(listedAs, written, lockfile.isV6), isOptional: need === 'optionalDependencies'};
        }),
      );
    },
    fail: lockfile.fail,
  };
}

/**
 * [132][133] Every package the direct runtime dependencies need, in turn, with the direct ones that bring each in, as
 * App Register's src/lib/services/lockfile-graph.ts does: a walk stops at another direct runtime dependency; past
 * WALK_MAX_STEPS "brought in by" is left out, and a file whose first walk alone passes it is refused.
 */
function indirectFromGraph(direct, graph) {
  const runtime = direct.filter((item) => !item.isDev && item.key !== null);
  const directKeys = new Set(runtime.map((item) => `${item.name.toLowerCase()}@${item.version}`));
  const stops = new Set(runtime.map((item) => item.key));
  const found = new Map();
  let reachSteps = 0;
  const isReached = walkGraph(runtime.map((item) => item.key), stops, graph, (target) => {
    const key = `${target.name.toLowerCase()}@${target.version}`;
    const isRecordable = isPackageName(target.name) && target.version !== '' && target.version.length <= VERSION_MAX_LENGTH && !WHITESPACE_OR_CONTROL.test(target.version);
    if (!directKeys.has(key) && isRecordable && !found.has(key)) {
      found.set(key, {name: target.name, version: target.version, via: new Set()});
    }
  }, () => ++reachSteps <= WALK_MAX_STEPS);
  if (!isReached) {
    throw graph.fail('is too large to read: its packages need each other more often than a lockfile can');
  }
  let steps = 0;
  for (const item of runtime) {
    const visit = (target) => found.get(`${target.name.toLowerCase()}@${target.version}`)?.via.add(item.name);
    if (!walkGraph([item.key], stops, graph, visit, () => ++steps <= WALK_MAX_STEPS)) {
      found.forEach((known) => known.via.clear());
      break;
    }
  }
  return [...found.values()]
    .map(({name, version, via}) => {
      const names = [...via].sort((a, b) => a.localeCompare(b));
      return {ecosystem: NPM, name, version, via: names.slice(0, VIA_MAX), viaCount: names.length};
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}

function walkGraph(starts, stops, graph, visit, canStep) {
  const seen = new Set(starts);
  const queue = [...starts];
  while (queue.length > 0) {
    for (const {target, isOptional} of graph.needs(queue.pop())) {
      if (!canStep()) {
        return false;
      }
      if (target.key === null || seen.has(target.key) || stops.has(target.key)) {
        continue;
      }
      if (!graph.has(target.key)) {
        if (isOptional) {
          continue;
        }
        throw graph.fail(`lists ${target.name}@${target.version} but does not describe it`);
      }
      seen.add(target.key);
      queue.push(target.key);
      visit(target);
    }
  }
  return true;
}

/** The direct runtime packages a report sends: once per name, as the last list has them; the same name twice in one list is refused. */
function runtimePackages(direct, file) {
  const listed = new Set();
  for (const item of direct) {
    const listKey = `${item.section}:${item.name.toLowerCase()}`;
    if (listed.has(listKey)) {
      throw new Error(`"${item.name}" is listed more than once in ${file}`);
    }
    listed.add(listKey);
  }
  const byName = new Map(direct.map((item) => [item.name.toLowerCase(), item]));
  return [...byName.values()].filter((item) => !item.isDev && item.key !== null).map(({name, version}) => ({ecosystem: NPM, name, version}));
}

/**
 * [133] The direct runtime dependencies and indirect runtime packages of a yarn.lock, classic or Berry, with the
 * project's package.json (which says what is direct and what is dev-only), by the same rules as App Register's own
 * reading (src/lib/services/yarn-lockfile.ts), which a test holds this to. A file it cannot read is refused whole.
 */
export function readYarnLockfile(text, packageJsonText) {
  let packageJson;
  try {
    packageJson = JSON.parse(packageJsonText);
  } catch {
    packageJson = null;
  }
  if (!isPlain(packageJson)) {
    throw new Error(`The ${PACKAGE_JSON} beside ${YARN_LOCKFILE} is not a JSON object`);
  }
  const isClassic = /^# yarn lockfile v1\s*$/m.test(text);
  const lockfile = isClassic ? readClassicYarn(text) : readBerryYarn(text);
  let unreadImporters;
  if (isClassic) {
    const field = isPlain(packageJson.workspaces) ? packageJson.workspaces.packages : packageJson.workspaces;
    unreadImporters = Array.isArray(field) ? field.filter((item) => typeof item === 'string') : [];
  } else {
    const folders = new Set();
    for (const entry of lockfile.entries.values()) {
      const at = entry.resolution?.indexOf('@workspace:') ?? -1;
      const folder = at > 0 ? entry.resolution.slice(at + '@workspace:'.length) : null;
      if (folder !== null && folder !== '.') {
        folders.add(folder);
      }
    }
    unreadImporters = [...folders];
  }
  const direct = PNPM_SECTIONS.flatMap(({key, isDev}) => {
    const section = packageJson[key];
    if (section === undefined) {
      return [];
    }
    if (!isPlain(section) || Object.values(section).some((range) => typeof range !== 'string')) {
      throw new Error(`"${key}" in ${PACKAGE_JSON} must map package names to versions`);
    }
    return Object.entries(section).map(([listedAs, range]) => {
      const resolved = resolveYarn(listedAs, range, lockfile, isClassic, true);
      if (resolved.key !== null && !lockfile.entries.has(resolved.key)) {
        if (isClassic && unreadImporters.length > 0) {
          return {name: listedAs, version: `workspace:${range}`, key: null, isDev, section: key};
        }
        throw lockfile.fail(`does not list ${listedAs}@${range}, which ${PACKAGE_JSON} asks for`);
      }
      return {...resolved, isDev, section: key};
    });
  });
  const graph = {
    has: (key) => lockfile.entries.has(key),
    needs: (key) => {
      const entry = lockfile.entries.get(key);
      return Object.entries(entry?.needs ?? {}).map(([name, range]) => ({target: resolveYarn(name, range, lockfile, isClassic, false), isOptional: entry.optional.has(name)}));
    },
    fail: lockfile.fail,
  };
  return {packages: runtimePackages(direct, PACKAGE_JSON), indirectPackages: indirectFromGraph(direct, graph), unreadImporters: unreadImporters.sort()};
}

/** A dependency's real name, installed version and key in yarn.lock; a local one, or a direct patch:, is not followed. */
function resolveYarn(listedAs, range, lockfile, isClassic, isDirect) {
  if (LOCAL_PREFIXES.some((prefix) => range.startsWith(prefix)) && !(range.startsWith('patch:') && !isDirect)) {
    return {name: listedAs, version: range, key: null};
  }
  const asWritten = `${listedAs}@${range}`;
  const descriptor = isClassic || /^[a-z]+:/.test(range) || lockfile.entries.has(asWritten) ? asWritten : `${listedAs}@npm:${range}`;
  const entry = lockfile.entries.get(descriptor);
  const workspace = entry?.resolution?.indexOf('@workspace:') ?? -1;
  if (entry && workspace > 0) {
    return {name: listedAs, version: entry.resolution.slice(workspace + 1), key: null};
  }
  const named = entry?.resolution ?? (range.startsWith('npm:') ? range.slice('npm:'.length) : null);
  const at = named ? named.indexOf('@', named.startsWith('@') ? 1 : 0) : -1;
  const realName = at > 0 && isPackageName(named.slice(0, at)) ? named.slice(0, at) : listedAs;
  return {name: realName, version: entry?.version ?? range, key: entry?.id ?? descriptor};
}

/** Classic yarn.lock: `descriptor[, descriptor…]:` blocks with indented `key value` lines and dependency lists. */
function readClassicYarn(text) {
  const fail = (problem) => new Error(`${YARN_LOCKFILE} (format 1) ${problem}`);
  const entries = new Map();
  let current = null;
  let section = null;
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
      const descriptors = yarnTokens(content.slice(0, -1), ', ', fail, where);
      if (descriptors.length === 0 || descriptors.some((descriptor) => descriptor === '')) {
        throw fail(`could not be read ${where}: a package has no name`);
      }
      current = {id: descriptors[0] ?? '', version: '', resolution: null, needs: {}, optional: new Set()};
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
    if (indent === 2) {
      section = content.endsWith(':') ? content.slice(0, -1) : null;
      if (section === null) {
        const [key, value] = yarnTokens(content, ' ', fail, where);
        if (key === 'version') {
          current.version = value ?? '';
        }
      }
      return;
    }
    if (indent === 4 && (section === 'dependencies' || section === 'optionalDependencies')) {
      const [name, range] = yarnTokens(content, ' ', fail, where);
      if (range === undefined) {
        throw fail(`could not be read ${where}: "${name}" has no range`);
      }
      current.needs[name] = range;
      if (section === 'optionalDependencies') {
        current.optional.add(name);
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
  return {entries, fail};
}

function yarnTokens(text, separator, fail, where) {
  const found = [];
  let rest = text;
  while (rest !== '') {
    if (rest.startsWith('"')) {
      let end = -1;
      for (let i = 1; i < rest.length; i++) {
        if (rest[i] === '\\') {
          i++;
        } else if (rest[i] === '"') {
          end = i;
          break;
        }
      }
      if (end === -1) {
        throw fail(`could not be read ${where}: a quote is not closed`);
      }
      try {
        found.push(JSON.parse(rest.slice(0, end + 1)));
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

/** Berry yarn.lock: YAML, one key per package (its descriptors joined by ", "). */
function readBerryYarn(text) {
  let file;
  try {
    file = load(text, {schema: FAILSAFE_SCHEMA});
  } catch (error) {
    throw new Error(`${YARN_LOCKFILE} could not be read: ${error.reason ?? error.message}`);
  }
  const metadata = isPlain(file) ? file.__metadata : undefined;
  if (!isPlain(metadata) || typeof metadata.version !== 'string') {
    throw new Error(`This is not a ${YARN_LOCKFILE}: it has no __metadata version`);
  }
  const fail = (problem) => new Error(`${YARN_LOCKFILE} (format ${metadata.version}) ${problem}`);
  const entries = new Map();
  for (const [key, value] of Object.entries(file)) {
    if (key === '__metadata') {
      continue;
    }
    if (!isPlain(value) || typeof value.version !== 'string' || typeof value.resolution !== 'string') {
      throw fail(`describes ${key} in a shape it cannot read`);
    }
    const needs = value.dependencies ?? {};
    if (!isPlain(needs) || Object.values(needs).some((range) => typeof range !== 'string')) {
      throw fail(`gives a dependency of ${key} with no range`);
    }
    const meta = value.dependenciesMeta ?? {};
    if (!isPlain(meta)) {
      throw fail(`describes the dependencies of ${key} in a shape it cannot read`);
    }
    const optional = new Set(Object.keys(meta).filter((name) => isPlain(meta[name]) && meta[name].optional === 'true'));
    const descriptors = key.split(', ').map((descriptor) => descriptor.trim());
    const entry = {id: descriptors[0], version: value.version, resolution: value.resolution, needs, optional};
    for (const descriptor of descriptors) {
      if (entries.has(descriptor)) {
        throw fail(`lists ${descriptor} twice`);
      }
      entries.set(descriptor, entry);
    }
  }
  return {entries, fail};
}

/**
 * [134] The direct runtime dependencies and indirect runtime packages of a bun.lock (JSON with trailing commas), by
 * the same rules as App Register's own reading (src/lib/services/bun-lockfile.ts), which a test holds this to.
 */
export function readBunLockfile(text) {
  const withoutComments = outsideStrings(text, (t, at) => {
    if (t.startsWith('//', at)) {
      const end = t.indexOf('\n', at);
      return (end === -1 ? t.length : end) - at;
    }
    if (t.startsWith('/*', at)) {
      const end = t.indexOf('*/', at + 2);
      return (end === -1 ? t.length : end + 2) - at;
    }
    return 0;
  });
  const strict = outsideStrings(withoutComments, (t, at) => (t[at] === ',' && /^\s*[}\]]/.test(t.slice(at + 1, at + 257)) ? 1 : 0));
  let file;
  try {
    file = JSON.parse(strict);
  } catch (error) {
    throw new Error(`${BUN_LOCKFILE} could not be read: ${error.message}`);
  }
  const fail = (problem) => new Error(`${BUN_LOCKFILE} (format ${file?.lockfileVersion}) ${problem}`);
  const root = isPlain(file?.workspaces) ? file.workspaces[''] : undefined;
  if (!isPlain(root)) {
    throw fail('has no root workspace ("")');
  }
  if (file.packages !== undefined && !isPlain(file.packages)) {
    throw fail('has a packages section that is not a list of packages');
  }
  const packages = new Map(
    Object.entries(file.packages ?? {}).map(([path, value]) => {
      // A registry package keeps its info third, a git one or a tarball second; a workspace or link has none.
      const info = !Array.isArray(value) || value.length < 2 ? undefined : typeof value[1] === 'string' ? value[2] : value[1];
      if (!Array.isArray(value) || typeof value[0] !== 'string' || (value.length > 1 && !isPlain(info))) {
        throw fail(`describes ${path} in a shape it cannot read`);
      }
      return [path, {resolution: value[0], info: info ?? {}}];
    }),
  );
  const resolveBun = (name, from) => {
    let base = from;
    for (;;) {
      const key = base === '' ? name : `${base}/${name}`;
      const entry = packages.get(key);
      if (entry) {
        const at = entry.resolution.indexOf('@', entry.resolution.startsWith('@') ? 1 : 0);
        const realName = at > 0 && isPackageName(entry.resolution.slice(0, at)) ? entry.resolution.slice(0, at) : name;
        const version = at > 0 ? entry.resolution.slice(at + 1) : entry.resolution;
        return {name: realName, version, key: LOCAL_PREFIXES.some((prefix) => version.startsWith(prefix)) ? null : key};
      }
      if (base === '') {
        return {name, version: '', key: name};
      }
      const parts = base.split('/');
      const lastIsScoped = parts.length >= 2 && parts[parts.length - 2].startsWith('@');
      base = parts.slice(0, parts.length - (lastIsScoped ? 2 : 1)).join('/');
    }
  };
  const direct = PNPM_SECTIONS.flatMap(({key, isDev}) => {
    const section = root[key];
    if (section === undefined) {
      return [];
    }
    if (!isPlain(section) || Object.values(section).some((range) => typeof range !== 'string')) {
      throw fail(`lists "${key}" in a shape it cannot read`);
    }
    return Object.entries(section).map(([listedAs, range]) => {
      const found = resolveBun(listedAs, '');
      const isLocal = LOCAL_PREFIXES.some((prefix) => range.startsWith(prefix));
      const resolved = found.key !== null && !packages.has(found.key) && isLocal ? {name: listedAs, version: range, key: null} : found;
      if (resolved.key !== null && !packages.has(resolved.key)) {
        throw fail(`does not list ${listedAs}, which the root workspace asks for`);
      }
      return {...resolved, isDev, section: key};
    });
  });
  const graph = {
    has: (key) => packages.has(key),
    needs: (key) => {
      const info = packages.get(key)?.info ?? {};
      return ['dependencies', 'optionalDependencies', 'peerDependencies'].flatMap((need) => {
        if (info[need] === undefined) {
          return [];
        }
        if (!isPlain(info[need])) {
          throw fail(`describes what ${key} needs in a shape it cannot read`);
        }
        return Object.keys(info[need]).map((name) => ({target: resolveBun(name, key), isOptional: need !== 'dependencies'}));
      });
    },
    fail,
  };
  const unreadImporters = Object.keys(file.workspaces).filter((path) => path !== '').sort();
  return {packages: runtimePackages(direct, BUN_LOCKFILE), indirectPackages: indirectFromGraph(direct, graph), unreadImporters};
}

/** `text` with `drop` applied outside strings: it answers how many characters to skip at a position, 0 to keep one. */
function outsideStrings(text, drop) {
  let out = '';
  let i = 0;
  while (i < text.length) {
    if (text[i] === '"') {
      let end = text.length;
      for (let j = i + 1; j < text.length; j++) {
        if (text[j] === '\\') {
          j++;
        } else if (text[j] === '"') {
          end = j + 1;
          break;
        }
      }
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

/** An npm package name, as App Register accepts one (`isNpmPackageName`), optionally scoped. */
function isPackageName(name) {
  return /^(@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/i.test(name) && name.length <= NAME_MAX_LENGTH;
}

/**
 * [132] Which lockfile to read: DEPLOY_LOCKFILE when set; else package.json's packageManager names it; else the only one
 * present; else the one the last commit changed most recently (`git log`). Two changed in the same commit, or no git
 * history to tell them apart, is refused with what to set, never guessed.
 * @param {{explicit?: string, exists?: (file: string) => boolean, readText?: (file: string) => string, lastChanged?: (file: string) => number | null}} [io]
 */
export function chooseLockfile({explicit = '', exists = existsSync, readText = (file) => readFileSync(file, 'utf8'), lastChanged = gitLastChanged} = {}) {
  if (explicit) {
    return explicit;
  }
  const named = packageManagerLockfile(exists(PACKAGE_JSON) ? readText(PACKAGE_JSON) : null);
  const namedFiles = named === NPM_LOCKFILE ? [NPM_SHRINKWRAP, NPM_LOCKFILE] : named ? [named] : [];
  const namedPresent = namedFiles.find((file) => exists(file));
  if (namedPresent) {
    return namedPresent;
  }
  const found = LOCKFILES.filter((file) => exists(file));
  // npm reads npm-shrinkwrap.json when both npm lockfiles are there: so does the report.
  const present = found.includes(NPM_SHRINKWRAP) ? found.filter((file) => file !== NPM_LOCKFILE) : found;
  if (present.length === 0 && exists(BUN_BINARY_LOCKFILE)) {
    throw new Error(BUN_BINARY_ADVICE);
  }
  if (present.length <= 1) {
    return present[0] ?? NPM_LOCKFILE;
  }
  const times = present.map((file) => lastChanged(file));
  const newest = Math.max(...times.map((time) => time ?? -Infinity));
  const newestFiles = present.filter((_, index) => times[index] === newest);
  if (times.some((time) => time === null) || newestFiles.length !== 1) {
    // A shallow checkout (actions/checkout's default) has one commit, so all seem changed by it: sending the wrong
    // lockfile's packages from production would rewrite the register, so the action stops and says what to set.
    throw new Error(`${present.join(', ')} are all here and git cannot tell which changed last (a shallow checkout has one commit): set "packageManager" in ${PACKAGE_JSON}, the action's lockfile input, or fetch-depth: 0`);
  }
  return newestFiles[0];
}

function packageManagerLockfile(packageJson) {
  try {
    const field = packageJson === null ? null : JSON.parse(packageJson)?.packageManager;
    const tool = typeof field === 'string' ? field.split('@')[0].trim().toLowerCase() : '';
    return Object.hasOwn(PACKAGE_MANAGER_LOCKFILE, tool) ? PACKAGE_MANAGER_LOCKFILE[tool] : null;
  } catch {
    return null;
  }
}

/** When the last commit changed a file, in seconds; null without git or history (a shallow clone has one commit). */
function gitLastChanged(file) {
  try {
    const seconds = Number(execFileSync('git', ['log', '-1', '--format=%ct', '--', file], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).trim());
    return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
  } catch {
    return null;
  }
}

/**
 * [130] The indirect runtime packages of a package-lock.json: every installed package that is not a direct dependency,
 * not a link and not marked dev or devOptional, once per name and version, with the direct runtime dependencies whose
 * tree reaches it (found as Node finds a package: the folder that needs it, then each enclosing node_modules). The same
 * rules as App Register's own reading (src/lib/services/lockfile-tree.ts), which a test holds this to.
 */
export function indirectFromLockfile(text) {
  const lock = JSON.parse(text);
  const installed = lock?.packages;
  const root = installed?.[LOCKFILE_ROOT];
  if (!installed || !root) {
    throw new Error('This package-lock.json has no "packages" section: create it with npm 7 or newer');
  }
  // Only runtime dependencies are direct: one listed in devDependencies that a runtime package needs runs, so it is sent here.
  const direct = [...new Set(RUNTIME_SECTIONS.flatMap((section) => Object.keys(root[section] ?? {})))].map((listedAs) => {
    const entry = installed[MODULES_PREFIX + listedAs];
    return {listedAs, name: entry?.name ?? listedAs, version: entry?.version};
  });
  const directPaths = new Set(direct.map((item) => MODULES_PREFIX + item.listedAs));
  const viaByPath = reachedFrom(installed, direct, directPaths) ?? new Map();
  const directKeys = new Set(direct.map((item) => `${item.name.toLowerCase()}@${item.version}`));
  const byKey = new Map();
  for (const [path, entry] of Object.entries(installed)) {
    const at = path.lastIndexOf(MODULES_PREFIX);
    if (at === -1 || directPaths.has(path) || !entry || entry.link === true || entry.dev === true || entry.devOptional === true || typeof entry.version !== 'string' || !entry.version || WHITESPACE_OR_CONTROL.test(entry.version)) {
      continue;
    }
    const name = typeof entry.name === 'string' ? entry.name : path.slice(at + MODULES_PREFIX.length);
    const key = `${name.toLowerCase()}@${entry.version}`;
    if (directKeys.has(key)) {
      continue;
    }
    const known = byKey.get(key) ?? {name, version: entry.version, via: new Set()};
    viaByPath.get(path)?.forEach((via) => known.via.add(via));
    byKey.set(key, known);
  }
  return [...byKey.values()]
    .map(({name, version, via}) => {
      const names = [...via].sort((a, b) => a.localeCompare(b));
      return {ecosystem: NPM, name, version, via: names.slice(0, VIA_MAX), viaCount: names.length};
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}

/** The lockfile's folders as a tree, read once: the packages in each folder's node_modules by name, and each path's depth. */
function treeOf(installed) {
  const tree = {inFolder: new Map(), depthOf: new Map(), parentOf: new Map()};
  for (const path of Object.keys(installed)) {
    const at = path.lastIndexOf(MODULES_PREFIX);
    if (at === -1) {
      continue;
    }
    const folder = at === 0 ? '' : path.slice(0, at - 1);
    const names = tree.inFolder.get(folder) ?? new Map();
    tree.inFolder.set(folder, names.set(path.slice(at + MODULES_PREFIX.length), path));
    tree.depthOf.set(path, path.split(MODULES_PREFIX).length - 1);
  }
  return tree;
}

/**
 * For each installed path, the direct runtime dependencies whose tree reaches it; a walk stops at another direct one
 * and at a path nested deeper than NESTING_MAX. Null past WALK_MAX_STEPS folders looked in.
 */
function reachedFrom(installed, roots, directPaths) {
  const tree = treeOf(installed);
  const viaByPath = new Map();
  const walk = {steps: 0};
  for (const root of roots) {
    const start = MODULES_PREFIX + root.listedAs;
    const seen = new Set([start]);
    const queue = [start];
    while (queue.length > 0) {
      const path = queue.pop();
      const linked = installed[path];
      const from = linked?.link === true && typeof linked.resolved === 'string' ? linked.resolved : path;
      const entry = installed[from] ?? {};
      for (const needed of NEEDS.flatMap((key) => Object.keys(entry[key] ?? {}))) {
        const target = resolve(tree, from, needed, walk);
        if (walk.steps > WALK_MAX_STEPS) {
          return null;
        }
        if (target !== null && !seen.has(target) && !directPaths.has(target) && tree.depthOf.get(target) <= NESTING_MAX) {
          seen.add(target);
          queue.push(target);
          viaByPath.set(target, (viaByPath.get(target) ?? new Set()).add(root.name));
        }
      }
    }
  }
  return viaByPath;
}

/** Where Node finds `name` from `from`: its own node_modules, then each enclosing one. Each folder looked in is a step. */
function resolve(tree, from, name, walk) {
  for (let folder = from; folder !== null && ++walk.steps <= WALK_MAX_STEPS; folder = enclosing(tree, folder)) {
    const found = tree.inFolder.get(folder)?.get(name);
    if (found !== undefined) {
      return found;
    }
  }
  return null;
}

/** The folder whose node_modules holds `folder` ('' for a top-level one); null for the project's own. */
function enclosing(tree, folder) {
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

/**
 * @typedef {{ecosystem: string, name: string, version: string, via: string[], viaCount: number}} IndirectReportPackage
 * @typedef {{ecosystem: string, name: string, version: string}} ReportPackage
 */

/**
 * The report's body. [130] The indirect list goes with it while the report stays within App Register's limits; past
 * them it is left out (App Register then keeps the app's indirect packages as they were), and `isIndirectLeftOut` says so.
 */
/** @param {{buildId: string, environment: string, component: string, commit: string, packages: ReportPackage[], indirectPackages?: IndirectReportPackage[] | null}} report */
export function reportBody({buildId, environment, component, commit, packages, indirectPackages = null}) {
  const direct = {buildId, environment, component, commit, packages};
  if (!indirectPackages) {
    return {body: JSON.stringify(direct), isIndirectLeftOut: false};
  }
  const body = JSON.stringify({...direct, indirectPackages});
  const isTooBig = indirectPackages.length > MAX_PACKAGES || Buffer.byteLength(body) > MAX_BODY_BYTES;
  return isTooBig ? {body: JSON.stringify(direct), isIndirectLeftOut: true} : {body, isIndirectLeftOut: false};
}

/**
 * Posts the report and answers App Register's summary of it; any answer other than 200 or 201 is an error.
 * @param {{url: string, apiKey: string, appId: string, buildId: string, environment: string, component?: string, commit: string, packages: ReportPackage[], indirectPackages?: IndirectReportPackage[] | null}} report
 * @param {typeof fetch} [send]
 */
export async function sendReport({url, apiKey, appId, buildId, environment, component = DEFAULT_COMPONENT, commit, packages, indirectPackages = null}, send = fetch) {
  const endpoint = `${registerUrl(url)}/api/apps/${encodeURIComponent(appId)}/deploy-reports`;
  const {body, isIndirectLeftOut} = reportBody({buildId, environment, component, commit, packages, indirectPackages});
  if (isIndirectLeftOut) {
    console.warn(`App Register: ${indirectPackages.length} indirect packages are past the report's limits, so they were left out of this report`);
  }
  const response = await send(endpoint, {
    method: 'POST',
    headers: {authorization: `Bearer ${apiKey}`, 'content-type': 'application/json'},
    body,
  });
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`App Register answered ${response.status}: ${answer.error ?? response.statusText}`);
  }
  return answer.report;
}

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is not set`);
  }
  return value;
}

async function main() {
  const path = chooseLockfile({explicit: process.env.DEPLOY_LOCKFILE?.trim()});
  const lockfile = readFileSync(path, 'utf8');
  const kind = basename(path);
  const read =
    kind === PNPM_LOCKFILE
      ? readPnpmLockfile(lockfile)
      : kind === YARN_LOCKFILE
        ? readYarnLockfile(lockfile, readFileSync(join(dirname(path), PACKAGE_JSON), 'utf8'))
        : kind === BUN_LOCKFILE
          ? readBunLockfile(lockfile)
          : null;
  if (read?.unreadImporters.length) {
    console.warn(`App Register: only the root project of this workspace is reported; not read: ${read.unreadImporters.join(', ')}`);
  }
  const report = await sendReport({
    url: required('APP_REGISTER_URL'),
    apiKey: required('APP_REGISTER_DEPLOY_KEY'),
    appId: required('APP_REGISTER_APP_ID'),
    buildId: required('DEPLOY_BUILD_ID'),
    environment: required('DEPLOY_ENVIRONMENT'),
    component: process.env.DEPLOY_COMPONENT?.trim() || DEFAULT_COMPONENT,
    commit: required('DEPLOY_COMMIT'),
    packages: read ? read.packages : packagesFromLockfile(lockfile),
    indirectPackages: read ? read.indirectPackages : indirectFromLockfile(lockfile),
  });
  console.log(`App Register: read ${path}`);
  const {added, removed, changed} = report.changes;
  console.log(`App Register: build ${report.buildId} (${report.environment}, ${report.component}): ${added} added, ${removed} removed, ${changed} changed; notices are checked next`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`App Register deploy report failed: ${error.message}`);
    process.exitCode = 1;
  });
}
