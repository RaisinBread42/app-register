#!/usr/bin/env node
/**
 * [85] App Register deploy report: reads the lock file of the build being deployed (npm's package-lock.json, v2 or
 * newer) and posts its direct runtime dependencies, with their installed versions, to App Register. [130] It also posts
 * the indirect runtime packages (every other package installed that the lockfile does not mark dev or devOptional),
 * each with the direct packages that bring it in, as a separate list App Register accepts as optional. Plain Node, no
 * packages to install. The key is read from the environment and never printed.
 *
 * Environment: APP_REGISTER_URL, APP_REGISTER_DEPLOY_KEY (a deploy key from Settings › API keys), APP_REGISTER_APP_ID,
 * DEPLOY_BUILD_ID, DEPLOY_ENVIRONMENT, DEPLOY_COMMIT, DEPLOY_COMPONENT (default main: which pipeline of the application
 * this is, when several deploy it) and DEPLOY_LOCKFILE (default package-lock.json).
 * The address must be https, so the key never travels in clear; http is accepted for localhost only, for tests.
 */
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const LOCKFILE_ROOT = '';
const MODULES_PREFIX = 'node_modules/';
/** Runtime dependencies only: dev dependencies are not deployed. */
const RUNTIME_SECTIONS = ['dependencies', 'optionalDependencies'];
const NPM = 'npm';
const DEFAULT_LOCKFILE = 'package-lock.json';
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
  const lockfile = readFileSync(process.env.DEPLOY_LOCKFILE?.trim() || DEFAULT_LOCKFILE, 'utf8');
  const report = await sendReport({
    url: required('APP_REGISTER_URL'),
    apiKey: required('APP_REGISTER_DEPLOY_KEY'),
    appId: required('APP_REGISTER_APP_ID'),
    buildId: required('DEPLOY_BUILD_ID'),
    environment: required('DEPLOY_ENVIRONMENT'),
    component: process.env.DEPLOY_COMPONENT?.trim() || DEFAULT_COMPONENT,
    commit: required('DEPLOY_COMMIT'),
    packages: packagesFromLockfile(lockfile),
    indirectPackages: indirectFromLockfile(lockfile),
  });
  const {added, removed, changed} = report.changes;
  console.log(`App Register: build ${report.buildId} (${report.environment}, ${report.component}): ${added} added, ${removed} removed, ${changed} changed; notices are checked next`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`App Register deploy report failed: ${error.message}`);
    process.exitCode = 1;
  });
}
