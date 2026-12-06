#!/usr/bin/env node
/**
 * [85] App Register deploy report: reads the lock file of the build being deployed (npm's package-lock.json, v2 or
 * newer) and posts its direct runtime dependencies, with their installed versions, to App Register. [130] It also posts
 * the indirect runtime packages (every other package installed that the lockfile does not mark dev or devOptional),
 * each with the direct packages that bring it in, as a separate list App Register accepts as optional. [132] It reads
 * pnpm's pnpm-lock.yaml (format 6 or 9) the same way, with js-yaml vendored beside it (./vendor). Plain Node, no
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
import {basename} from 'node:path';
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
const PACKAGE_MANAGER_LOCKFILE = {npm: NPM_LOCKFILE, pnpm: PNPM_LOCKFILE};
/** [132] App Register's longest package name and version. */
const NAME_MAX_LENGTH = 214;
const VERSION_MAX_LENGTH = 256;
/** [132] A dependency on a local folder: no registry knows it, so it is not reported. */
const LOCAL_PREFIXES = ['link:', 'file:'];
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
  // The same package twice in one list is refused, as App Register refuses it; in several lists the last one counts.
  const listed = new Set();
  for (const item of direct) {
    const listKey = `${item.section}:${item.name.toLowerCase()}`;
    if (listed.has(listKey)) {
      throw new Error(`"${item.name}" is listed more than once in ${PNPM_LOCKFILE}`);
    }
    listed.add(listKey);
  }
  const byName = new Map(direct.map((item) => [item.name.toLowerCase(), item]));
  const runtime = [...byName.values()].filter((item) => !item.isDev && item.key !== null);
  const packages = runtime.map(({name, version}) => ({ecosystem: NPM, name, version}));
  const unreadImporters = importers ? Object.keys(importers).filter((path) => path !== PNPM_ROOT).sort() : [];
  return {packages, indirectPackages: pnpmIndirect(direct, runtime, lockfile), unreadImporters};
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

/** Every package the direct runtime dependencies need, in turn, with the direct ones that bring it in (none past WALK_MAX_STEPS). */
function pnpmIndirect(direct, runtime, lockfile) {
  const directKeys = new Set(runtime.map((item) => `${item.name.toLowerCase()}@${item.version}`));
  const stops = new Set(runtime.map((item) => item.key));
  const found = new Map();
  let reachSteps = 0;
  const isReached = walkPnpm(runtime.map((item) => item.key), stops, lockfile, (target) => {
    const key = `${target.name.toLowerCase()}@${target.version}`;
    const isRecordable = isPackageName(target.name) && target.version !== '' && target.version.length <= VERSION_MAX_LENGTH && !WHITESPACE_OR_CONTROL.test(target.version);
    if (!directKeys.has(key) && isRecordable && !found.has(key)) {
      found.set(key, {name: target.name, version: target.version, via: new Set()});
    }
  }, () => ++reachSteps <= WALK_MAX_STEPS);
  if (!isReached) {
    throw lockfile.fail('is too large to read: its packages need each other more often than a lockfile can');
  }
  let steps = 0;
  for (const item of runtime) {
    const visit = (target) => found.get(`${target.name.toLowerCase()}@${target.version}`)?.via.add(item.name);
    if (!walkPnpm([item.key], stops, lockfile, visit, () => ++steps <= WALK_MAX_STEPS)) {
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

function walkPnpm(starts, stops, lockfile, visit, canStep = () => true) {
  const seen = new Set(starts);
  const queue = [...starts];
  while (queue.length > 0) {
    const key = queue.pop();
    const entry = Object.hasOwn(lockfile.graph, key) ? lockfile.graph[key] : undefined;
    for (const need of ['dependencies', 'optionalDependencies']) {
      for (const [listedAs, written] of Object.entries(isPlain(entry?.[need]) ? entry[need] : {})) {
        if (!canStep()) {
          return false;
        }
        if (typeof written !== 'string') {
          throw lockfile.fail(`gives no version for "${listedAs}"`);
        }
        const target = resolvePnpm(listedAs, written, lockfile.isV6);
        if (target.key === null || seen.has(target.key) || stops.has(target.key)) {
          continue;
        }
        if (!Object.hasOwn(lockfile.graph, target.key)) {
          if (need === 'optionalDependencies') {
            continue;
          }
          throw lockfile.fail(`lists ${target.name}@${target.version} but does not describe it`);
        }
        seen.add(target.key);
        queue.push(target.key);
        visit(target);
      }
    }
  }
  return true;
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
  if (named && exists(named)) {
    return named;
  }
  const present = [NPM_LOCKFILE, PNPM_LOCKFILE].filter((file) => exists(file));
  if (present.length <= 1) {
    return present[0] ?? NPM_LOCKFILE;
  }
  const [npmTime, pnpmTime] = present.map((file) => lastChanged(file));
  if (npmTime === null || pnpmTime === null || npmTime === pnpmTime) {
    // A shallow checkout (actions/checkout's default) has one commit, so both seem changed by it: sending the wrong
    // lockfile's packages from production would rewrite the register, so the action stops and says what to set.
    throw new Error(`Both ${NPM_LOCKFILE} and ${PNPM_LOCKFILE} are here and git cannot tell which changed last (a shallow checkout has one commit): set "packageManager" in ${PACKAGE_JSON}, the action's lockfile input, or fetch-depth: 0`);
  }
  return pnpmTime > npmTime ? PNPM_LOCKFILE : NPM_LOCKFILE;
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
  const isPnpm = basename(path) === PNPM_LOCKFILE;
  const pnpm = isPnpm ? readPnpmLockfile(lockfile) : null;
  if (pnpm?.unreadImporters.length) {
    console.warn(`App Register: only the root project of this pnpm workspace is reported; not read: ${pnpm.unreadImporters.join(', ')}`);
  }
  const report = await sendReport({
    url: required('APP_REGISTER_URL'),
    apiKey: required('APP_REGISTER_DEPLOY_KEY'),
    appId: required('APP_REGISTER_APP_ID'),
    buildId: required('DEPLOY_BUILD_ID'),
    environment: required('DEPLOY_ENVIRONMENT'),
    component: process.env.DEPLOY_COMPONENT?.trim() || DEFAULT_COMPONENT,
    commit: required('DEPLOY_COMMIT'),
    packages: pnpm ? pnpm.packages : packagesFromLockfile(lockfile),
    indirectPackages: pnpm ? pnpm.indirectPackages : indirectFromLockfile(lockfile),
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
