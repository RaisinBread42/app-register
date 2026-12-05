#!/usr/bin/env node
/**
 * [85] App Register deploy report: reads the lock file of the build being deployed (npm's package-lock.json, v2 or
 * newer) and posts its direct runtime dependencies, with their installed versions, to App Register. Plain Node, no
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

/** Posts the report and answers App Register's summary of it; any answer other than 200 or 201 is an error. */
export async function sendReport({url, apiKey, appId, buildId, environment, component = DEFAULT_COMPONENT, commit, packages}, send = fetch) {
  const endpoint = `${registerUrl(url)}/api/apps/${encodeURIComponent(appId)}/deploy-reports`;
  const response = await send(endpoint, {
    method: 'POST',
    headers: {authorization: `Bearer ${apiKey}`, 'content-type': 'application/json'},
    body: JSON.stringify({buildId, environment, component, commit, packages}),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`App Register answered ${response.status}: ${body.error ?? response.statusText}`);
  }
  return body.report;
}

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is not set`);
  }
  return value;
}

async function main() {
  const report = await sendReport({
    url: required('APP_REGISTER_URL'),
    apiKey: required('APP_REGISTER_DEPLOY_KEY'),
    appId: required('APP_REGISTER_APP_ID'),
    buildId: required('DEPLOY_BUILD_ID'),
    environment: required('DEPLOY_ENVIRONMENT'),
    component: process.env.DEPLOY_COMPONENT?.trim() || DEFAULT_COMPONENT,
    commit: required('DEPLOY_COMMIT'),
    packages: packagesFromLockfile(readFileSync(process.env.DEPLOY_LOCKFILE?.trim() || DEFAULT_LOCKFILE, 'utf8')),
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
