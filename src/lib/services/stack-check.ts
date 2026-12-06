import {
  ADVISORY_POINTS,
  ADVISORY_SEVERITIES,
  BYTES_PER_KB,
  END_OF_LIFE_PAGE_URL,
  GITHUB_WEB_HOSTS,
  HTTPS_PROTOCOL,
  NPM_PACKAGE_PAGE_URL,
  STACK_CHECK_EOL_PACKAGES,
  STACK_CHECK_FINDING,
  STACK_CHECK_INPUT_MAX_BYTES,
  STACK_CHECK_MAX_PACKAGES,
  STACK_CHECK_NODE_ENGINE,
  STACK_CHECK_NODE_PRODUCT,
  STACK_CHECK_PROJECT_NAME_MAX_LENGTH,
  STACK_CHECK_SPEC_KIND,
  STACK_CHECK_SPEC_KINDS,
  VERSION_LAG,
  type AdvisorySeverity,
  type StackCheckFinding,
} from '@/lib/constants';
import type {FetchText} from '@/lib/monitoring/http';
import {endOfLifeUrl, endOfSupportDate} from '@/lib/monitoring/end-of-life';
import {advisoryUrl} from './advisories';
import {parsePackageFile} from './dependency-import';
import {SourceUnavailableError, ValidationError} from './errors';
import {isNpmPackageName, mapWithLimit, type PackageSources} from './package-sources';
import {isExactVersion, stripRange, versionLag} from './package-versions';
import {isPlainObject} from './validation';

/**
 * [91] The free stack check, with no workspace: a package list in, what the public sources say about it out. It reuses
 * the checks the register runs on an application's dependencies (npm latest and OSV advisories through
 * `package-sources.ts`, end of support through endoflife.date's `end-of-life.ts`) and stores nothing itself.
 */

/** A package as the file lists it; `version` is a kind label (STACK_CHECK_SPEC_KIND) for a local path or URL. */
export type StackInputPackage = {name: string; version: string; isDev: boolean};
export type StackInput = {projectName: string | null; nodeVersion: string | null; packages: StackInputPackage[]};

/**
 * A package the check looked up. `isOnNpm`: the public npm registry answered with a latest version for it.
 * `isVersionChecked`: OSV.dev was asked about this exact version (a range or tag is not matched to advisories).
 * `hasLowAdvisories`: OSV.dev knows only low-severity advisories for it, which are not counted as findings.
 */
export type StackPackage = {name: string; version: string; isDev: boolean; isOnNpm: boolean; isVersionChecked: boolean; hasLowAdvisories: boolean};

/** Something to fix, with the public page it comes from. `subject` is the package, or `engines.node`. */
export type StackFinding = {
  kind: StackCheckFinding;
  subject: string;
  version: string;
  /** What people call it ("Angular", "Node.js"); null for a plain package. */
  label: string | null;
  severity: AdvisorySeverity | null;
  advisoryId: string | null;
  summary: string | null;
  endOfSupportOn: string | null;
  latestVersion: string | null;
  sourceUrl: string;
};

export type StackResult = {projectName: string | null; nodeVersion: string | null; packages: StackPackage[]; findings: StackFinding[]};

export type StackSources = {packages: PackageSources; fetchText: FetchText};

const TOO_LONG = 'The check took too long: try again in a minute';
const NOT_A_PACKAGE_JSON = 'Paste a package.json, or the address of a public GitHub repository (https://github.com/owner/repository)';
const GIT_SUFFIX = '.git';
const REGISTRY_DOWN = 'The npm registry did not answer: try again in a minute';
const LOCAL_SPEC = /^(file|link|portal):|^[.~/]/;
const GIT_SPEC = /^(git(\+[a-z]+)?|github|gitlab|bitbucket|gist):|\.git(#.*)?$/;
const URL_SPEC = /^https?:/;
const NOT_REGISTRY_SPEC = /[:/]/;
const SEVERITY_RANK = (severity: AdvisorySeverity | null) => ADVISORY_SEVERITIES.indexOf(severity ?? ADVISORY_SEVERITIES[0]);

/** A public GitHub repository's owner and name from its web address, or null when the text is not one. Nothing is fetched. */
export function parseRepositoryUrl(text: string): {owner: string; name: string} | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  if (url.protocol !== HTTPS_PROTOCOL || !GITHUB_WEB_HOSTS.includes(url.hostname) || url.port || url.username || url.password) {
    return null;
  }
  const [owner, repository, ...rest] = url.pathname.split('/').filter(Boolean);
  const name = repository?.endsWith(GIT_SUFFIX) ? repository.slice(0, -GIT_SUFFIX.length) : repository;
  return owner && name && rest.length === 0 ? {owner, name} : null;
}

/** What a pasted (or fetched) package.json asks to be checked. Bad JSON, too big a file or too many packages are refused with words. */
export function readStackInput(text: string, fallbackName: string | null = null): StackInput {
  if (Buffer.byteLength(text) > STACK_CHECK_INPUT_MAX_BYTES) {
    throw new ValidationError(`The file is larger than ${STACK_CHECK_INPUT_MAX_BYTES / BYTES_PER_KB} KB`);
  }
  if (!text.trim().startsWith('{')) {
    throw new ValidationError(NOT_A_PACKAGE_JSON);
  }
  const packages = parsePackageFile(text);
  if (packages.length > STACK_CHECK_MAX_PACKAGES) {
    throw new ValidationError(`This file lists ${packages.length} packages; the free check takes at most ${STACK_CHECK_MAX_PACKAGES}`);
  }
  const file = JSON.parse(text) as Record<string, unknown>;
  const engines = isPlainObject(file.engines) ? file.engines : {};
  const node = typeof engines.node === 'string' ? stripRange(engines.node).slice(0, STACK_CHECK_PROJECT_NAME_MAX_LENGTH) : '';
  return {
    projectName: projectName(file.name) ?? projectName(fallbackName),
    nodeVersion: node || null,
    packages: packages.map(({name, currentVersion, isDev}) => ({name, version: specKind(currentVersion) ?? currentVersion, isDev})),
  };
}

/**
 * What a dependency that is not a registry version is (a local path, a git or tarball URL, `owner/repo`), or null for
 * a registry version, range or tag. Its text is never kept: it can hold a home folder's name or a token.
 */
function specKind(version: string): string | null {
  if (LOCAL_SPEC.test(version)) {
    return STACK_CHECK_SPEC_KIND.localPath;
  }
  if (GIT_SPEC.test(version)) {
    return STACK_CHECK_SPEC_KIND.gitUrl;
  }
  if (URL_SPEC.test(version)) {
    return STACK_CHECK_SPEC_KIND.tarballUrl;
  }
  if (version.includes('/')) {
    return STACK_CHECK_SPEC_KIND.gitUrl;
  }
  return NOT_REGISTRY_SPEC.test(version) ? STACK_CHECK_SPEC_KIND.other : null;
}

function projectName(value: unknown): string | null {
  const name = typeof value === 'string' ? value.trim().slice(0, STACK_CHECK_PROJECT_NAME_MAX_LENGTH) : '';
  return name || null;
}

/**
 * Checks every package and the Node.js version against the public sources, within `signal`'s time. A package the
 * registry answers 404 for (or that is a local path or URL, never looked up) is listed as not on npm and gets no other
 * finding. Any source not answering (npm, OSV.dev, endoflife.date) fails the whole check, so a result never claims
 * "no known issues" it did not check.
 */
export async function checkStack(input: StackInput, sources: StackSources, today: string, signal: AbortSignal): Promise<StackResult> {
  const latest = await mapWithLimit(input.packages, (pkg) => latestVersion(pkg, sources.packages, signal));
  const onNpm = input.packages.map((pkg, index) => ({...pkg, isOnNpm: latest[index] !== null}));
  const latestOf = (name: string) => latest[input.packages.findIndex((pkg) => pkg.name === name)] ?? null;

  const {findings: advisories, packages} = await advisoryFindings(onNpm, latestOf, sources.packages, signal);
  const endOfSupport = await endOfSupportFindings(input.nodeVersion, packages, sources.fetchText, today, signal);
  const pastEnd = new Set(endOfSupport.map((finding) => finding.subject));
  const outdated = packages
    .filter((pkg) => pkg.isOnNpm && !pkg.isDev && !pastEnd.has(pkg.name) && versionLag(pkg.version, latestOf(pkg.name)) === VERSION_LAG.major)
    .map((pkg) => finding(STACK_CHECK_FINDING.outdated, pkg.name, pkg.version, `${NPM_PACKAGE_PAGE_URL}/${pkg.name}`, {latestVersion: latestOf(pkg.name)}));
  return {projectName: input.projectName, nodeVersion: input.nodeVersion, packages, findings: [...advisories, ...endOfSupport, ...outdated]};
}

/**
 * The latest version, or null when the registry answered 404 (it does not know the package), the name cannot be on it,
 * or the version is a local path or URL. Any other failure fails the check: an unanswered package is not a clean one.
 */
async function latestVersion(pkg: StackInputPackage, sources: PackageSources, signal: AbortSignal): Promise<string | null> {
  if (!isNpmPackageName(pkg.name) || STACK_CHECK_SPEC_KINDS.includes(pkg.version)) {
    return null;
  }
  try {
    return await sources.latestVersion(pkg.name, signal);
  } catch {
    throw new SourceUnavailableError(signal.aborted ? TOO_LONG : REGISTRY_DOWN);
  }
}

/**
 * Every advisory that costs points in the register's health score (all but low), worst first, and the packages marked
 * with whether OSV.dev was asked (exact versions only) and whether it knows only low advisories for them.
 */
async function advisoryFindings(
  onNpm: Omit<StackPackage, 'isVersionChecked' | 'hasLowAdvisories'>[],
  latestOf: (name: string) => string | null,
  sources: PackageSources,
  signal: AbortSignal,
): Promise<{findings: StackFinding[]; packages: StackPackage[]}> {
  const packages = onNpm.map((pkg) => ({...pkg, isVersionChecked: pkg.isOnNpm && isExactVersion(pkg.version), hasLowAdvisories: false}));
  const exact = packages.filter((pkg) => pkg.isVersionChecked);
  if (exact.length === 0) {
    return {findings: [], packages};
  }
  let found;
  try {
    found = await sources.advisories(exact.map(({name, version}) => ({name, version})), signal);
  } catch {
    throw new SourceUnavailableError(signal.aborted ? TOO_LONG : 'OSV.dev did not answer: try again in a minute');
  }
  const counted = found.map((advisories) => advisories.filter((advisory) => ADVISORY_POINTS[advisory.severity] > 0));
  exact.forEach((pkg, index) => {
    pkg.hasLowAdvisories = counted[index].length === 0 && found[index].length > 0;
  });
  const findings = exact
    .flatMap((pkg, index) =>
      counted[index]
        .map((advisory) =>
          finding(STACK_CHECK_FINDING.advisory, pkg.name, pkg.version, advisoryUrl(advisory.id), {
            severity: advisory.severity,
            advisoryId: advisory.id,
            summary: advisory.summary || null,
            latestVersion: latestOf(pkg.name),
          }),
        ),
    )
    .sort((a, b) => SEVERITY_RANK(a.severity) - SEVERITY_RANK(b.severity));
  return {findings, packages};
}

/** Node.js and the packages endoflife.date tracks, when the version's support ended before `today`. Each product is read once. */
async function endOfSupportFindings(
  nodeVersion: string | null,
  packages: StackPackage[],
  fetchText: FetchText,
  today: string,
  signal: AbortSignal,
): Promise<StackFinding[]> {
  const tracked = packages
    .filter((pkg) => Object.hasOwn(STACK_CHECK_EOL_PACKAGES, pkg.name))
    .map((pkg) => ({subject: pkg.name, version: pkg.version, ...STACK_CHECK_EOL_PACKAGES[pkg.name]}));
  const lookups = nodeVersion ? [{subject: STACK_CHECK_NODE_ENGINE, version: nodeVersion, ...STACK_CHECK_NODE_PRODUCT}, ...tracked] : tracked;
  const products = [...new Set(lookups.map((lookup) => lookup.product))];
  let documents: string[];
  try {
    documents = await mapWithLimit(products, (product) => fetchText(endOfLifeUrl(product), signal));
  } catch {
    throw new SourceUnavailableError(signal.aborted ? TOO_LONG : 'endoflife.date did not answer: try again in a minute');
  }
  return lookups.flatMap(({subject, version, product, label}) => {
    const date = readEndDate(documents[products.indexOf(product)], version);
    return date !== null && date < today
      ? [finding(STACK_CHECK_FINDING.endOfSupport, subject, version, `${END_OF_LIFE_PAGE_URL}/${product}`, {label, endOfSupportOn: date})]
      : [];
  });
}

/** The end-of-support date, or null when the document is not in the expected shape or does not know the version. */
function readEndDate(document: string, version: string): string | null {
  try {
    return endOfSupportDate(document, version);
  } catch {
    throw new SourceUnavailableError('endoflife.date answered in an unexpected shape: try again later');
  }
}

function finding(kind: StackCheckFinding, subject: string, version: string, sourceUrl: string, details: Partial<StackFinding>): StackFinding {
  return {kind, subject, version, label: null, severity: null, advisoryId: null, summary: null, endOfSupportOn: null, latestVersion: null, sourceUrl, ...details};
}
