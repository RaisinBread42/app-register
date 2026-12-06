import {
  ADVISORY_SEVERITY,
  API_HEADER,
  DEPENDENCY_NAME_MAX_LENGTH,
  DEPENDENCY_VERSION_MAX_LENGTH,
  HTTP_METHOD,
  HTTP_STATUS,
  JSON_CONTENT_TYPE,
  MONITORING_CONCURRENCY,
  MONITORING_MAX_RESPONSE_BYTES,
  MONITORING_TIMEOUT_MS,
  MONITORING_USER_AGENT,
  NPM_REGISTRY_URL,
  OSV_API_URL,
  OSV_BATCH_SIZE,
  OSV_ECOSYSTEM_NPM,
  OSV_MAX_PAGES,
  type AdvisorySeverity,
} from '@/lib/constants';
import {readTextUpTo} from '@/lib/capped-body';
import {isAdvisoryId, normaliseAdvisory, type Advisory} from './advisories';
import {isExactVersion} from './package-versions';
import {isPlainObject} from './validation';

/**
 * The only module that talks to the outside world for dependency monitoring.
 * Two free, keyless sources:
 * - npm registry: `GET {registry}/{name}/latest` → `{ version }` (404 when unknown);
 * - OSV.dev: `POST /v1/querybatch` → advisory ids per package@version (paged with
 *   `next_page_token`), then `GET /v1/vulns/{id}` → summary, aliases and severity.
 * Only package names and versions leave the server. Tests pass a fake `fetch`.
 *
 * Nothing a source says is trusted: an answer that is too long or not in the
 * documented shape counts as no answer (the call throws), so it can never
 * replace a good earlier result.
 */

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export type PackageVersion = {name: string; version: string};

/**
 * [130] An advisory as found for one package@version, with the first version OSV lists as fixing it there (null when it
 * lists none). Left out by a source that does not say.
 */
export type CheckedAdvisory = Advisory & {fixedVersion?: string | null; highestFixedVersion?: string | null};

/** Both lookups stop early when `signal` aborts (the caller ran out of time). */
export type PackageSources = {
  /** The latest published version, or null when the registry does not know the package. Throws when it gives no usable answer. */
  latestVersion(name: string, signal?: AbortSignal): Promise<string | null>;
  /** Known advisories for each package@version, in the order given. Throws when the source gives no usable answer. */
  advisories(packages: PackageVersion[], signal?: AbortSignal): Promise<CheckedAdvisory[][]>;
};

/** npm's own rule for package names (older packages may use capitals). Anything else is never sent anywhere. */
const NPM_NAME = /^(@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/i;

export function isNpmPackageName(name: string): boolean {
  return name.length <= DEPENDENCY_NAME_MAX_LENGTH && NPM_NAME.test(name);
}

/** OSV ids for packages published as malware carry no severity; they are always critical. */
const MALWARE_ID_PREFIX = 'MAL-';

/** Severity words GitHub's advisory database uses, as OSV passes them on. */
const SEVERITY_BY_LABEL: Record<string, AdvisorySeverity> = {
  CRITICAL: ADVISORY_SEVERITY.critical,
  HIGH: ADVISORY_SEVERITY.high,
  MODERATE: ADVISORY_SEVERITY.medium,
  MEDIUM: ADVISORY_SEVERITY.medium,
  LOW: ADVISORY_SEVERITY.low,
};

/** One package's place in a batch: `index` is its position in the caller's list. */
type AdvisoryQuery = {index: number; package: PackageVersion; pageToken?: string};
type AdvisoryIdPage = {ids: string[]; nextPageToken?: string};
/** A response and the signal that ends its call, so the body is read under the same time limit. */
type Answer = {response: Response; stop: AbortSignal};

export function createPackageSources(send: Fetch = fetch): PackageSources {
  /** One call. The timeout (and the caller's `signal`) covers the whole answer, body included: see `json`. */
  async function request(url: string, init: RequestInit, signal?: AbortSignal): Promise<Answer> {
    const timeout = AbortSignal.timeout(MONITORING_TIMEOUT_MS);
    const stop = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const response = await send(url, {
      ...init,
      headers: {...init.headers, [API_HEADER.userAgent]: MONITORING_USER_AGENT},
      signal: stop,
      cache: 'no-store',
    });
    return {response, stop};
  }

  /**
   * The answer as JSON; throws on an error status, a body over the size cap, text
   * that is not JSON, or a body still arriving when the call's time is up.
   */
  async function json({response, stop}: Answer): Promise<unknown> {
    if (!response.ok) {
      throw new Error(`Monitoring source answered ${response.status}`);
    }
    const text = await readTextUpTo(response, MONITORING_MAX_RESPONSE_BYTES, stop);
    if (text === null) {
      throw new Error('Monitoring source answered more than the size cap');
    }
    return JSON.parse(text);
  }

  async function advisory(id: string, signal?: AbortSignal): Promise<Detail | null> {
    const found = await json(await request(`${OSV_API_URL}/vulns/${encodeURIComponent(id)}`, {}, signal));
    if (!isPlainObject(found)) {
      throw malformed();
    }
    if (found.withdrawn) {
      return null;
    }
    // Stored under the id that was asked for, whatever id the document itself claims.
    const normalised = normaliseAdvisory({id, aliases: found.aliases, summary: found.summary, severity: severityOf(id, found)});
    return normalised && {advisory: normalised, fixes: fixedVersions(found.affected)};
  }

  async function advisoryIdPage(queries: AdvisoryQuery[], signal?: AbortSignal): Promise<AdvisoryIdPage[]> {
    const sent = await request(
      `${OSV_API_URL}/querybatch`,
      {
        method: HTTP_METHOD.post,
        headers: {[API_HEADER.contentType]: JSON_CONTENT_TYPE},
        body: JSON.stringify({
          queries: queries.map(({package: {name, version}, pageToken}) => ({
            package: {name, ecosystem: OSV_ECOSYSTEM_NPM},
            version,
            ...(pageToken ? {page_token: pageToken} : {}),
          })),
        }),
      },
      signal,
    );
    const answer = await json(sent);
    const results = isPlainObject(answer) ? answer.results : undefined;
    if (!Array.isArray(results) || results.length !== queries.length) {
      throw malformed();
    }
    return results.map(readIdPage);
  }

  /**
   * Every advisory id for each package, following `next_page_token` for at most
   * OSV_MAX_PAGES pages. A package with still more pages keeps the ids found so far.
   */
  async function advisoryIds(packages: PackageVersion[], signal?: AbortSignal): Promise<string[][]> {
    const ids = packages.map(() => new Set<string>());
    let pending: AdvisoryQuery[] = packages.map((pkg, index) => ({index, package: pkg}));
    for (let page = 0; page < OSV_MAX_PAGES && pending.length > 0; page++) {
      const answers = await advisoryIdPage(pending, signal);
      const unfinished: AdvisoryQuery[] = [];
      pending.forEach((query, position) => {
        const {ids: found, nextPageToken} = answers[position];
        found.forEach((id) => ids[query.index].add(id));
        if (nextPageToken) {
          unfinished.push({...query, pageToken: nextPageToken});
        }
      });
      pending = unfinished;
    }
    return ids.map((found) => [...found]);
  }

  return {
    async latestVersion(name, signal) {
      // A scoped name keeps its "@" and has its "/" encoded: @types%2Fnode.
      const url = `${NPM_REGISTRY_URL}/${encodeURIComponent(name).replace('%40', '@')}/latest`;
      const sent = await request(url, {}, signal);
      if (sent.response.status === HTTP_STATUS.notFound) {
        return null;
      }
      const answer = await json(sent);
      const version = isPlainObject(answer) ? answer.version : undefined;
      if (typeof version !== 'string' || version === '' || version.length > DEPENDENCY_VERSION_MAX_LENGTH) {
        throw malformed();
      }
      return version;
    },

    async advisories(packages, signal) {
      const idsPerPackage: string[][] = [];
      for (let start = 0; start < packages.length; start += OSV_BATCH_SIZE) {
        idsPerPackage.push(...(await advisoryIds(packages.slice(start, start + OSV_BATCH_SIZE), signal)));
      }
      const uniqueIds = [...new Set(idsPerPackage.flat())];
      const details = new Map<string, Detail | null>();
      await mapWithLimit(uniqueIds, async (id) => {
        details.set(id, await advisory(id, signal));
      });
      return idsPerPackage.map((ids, index) =>
        ids.flatMap((id) => {
          const detail = details.get(id);
          const fixes = detail?.fixes.get(packages[index].name.toLowerCase()) ?? [];
          return detail ? [{...detail.advisory, fixedVersion: firstFixAfter(fixes, packages[index].version), highestFixedVersion: highestFix(fixes)}] : [];
        }),
      );
    },
  };
}

/** One advisory's document: the advisory, and the versions OSV lists as fixing it, by npm package name (lower case). */
type Detail = {advisory: Advisory; fixes: Map<string, string[]>};

/** Most fixed versions read from one advisory, so a hostile answer cannot make the work grow. */
const FIXES_READ_MAX = 200;

/**
 * [130] The `fixed` events of an OSV document's `affected` list, for npm packages only, by package name. Each must be an
 * exact version (anything else is dropped): it is shown to people as the version to move to.
 */
function fixedVersions(affected: unknown): Map<string, string[]> {
  const fixes = new Map<string, string[]>();
  let read = 0;
  for (const item of Array.isArray(affected) ? affected : []) {
    const pkg = isPlainObject(item) && isPlainObject(item.package) ? item.package : undefined;
    if (!pkg || pkg.ecosystem !== OSV_ECOSYSTEM_NPM || typeof pkg.name !== 'string' || !Array.isArray(item.ranges)) {
      continue;
    }
    for (const range of item.ranges) {
      for (const event of isPlainObject(range) && Array.isArray(range.events) ? range.events : []) {
        const fixed = isPlainObject(event) ? event.fixed : undefined;
        if (read < FIXES_READ_MAX && typeof fixed === 'string' && fixed.length <= DEPENDENCY_VERSION_MAX_LENGTH && isExactVersion(fixed)) {
          read++;
          const key = pkg.name.toLowerCase();
          fixes.set(key, [...(fixes.get(key) ?? []), fixed]);
        }
      }
    }
  }
  return fixes;
}

const RELEASE_PARTS = /^(\d+)\.(\d+)\.(\d+)/;

/** Major, minor and patch of an exact version, compared in that order (a pre-release counts as its release). */
function compareReleases(a: string, b: string): number {
  const [left, right] = [RELEASE_PARTS.exec(a), RELEASE_PARTS.exec(b)];
  const difference = [1, 2, 3].map((part) => Number(left?.[part] ?? 0) - Number(right?.[part] ?? 0)).find((delta) => delta !== 0);
  return difference ?? 0;
}

/** [130] The lowest fixed version above the one installed: the one to move to. Null when OSV lists none above it. */
function firstFixAfter(fixes: string[], installed: string): string | null {
  const later = fixes.filter((fixed) => compareReleases(fixed, installed) > 0).sort(compareReleases);
  return later[0] ?? null;
}

/** [150] The highest fixed version over every affected range: only at or above it is a version known to have the fix. */
function highestFix(fixes: string[]): string | null {
  return [...fixes].sort(compareReleases).at(-1) ?? null;
}

function malformed(): Error {
  return new Error('Monitoring source answered in an unexpected shape');
}

/** One package's entry in a batch answer; OSV answers `{}` when it knows no advisory. */
function readIdPage(result: unknown): AdvisoryIdPage {
  const vulns = isPlainObject(result) ? (result.vulns ?? []) : undefined;
  if (!isPlainObject(result) || !Array.isArray(vulns)) {
    throw malformed();
  }
  const ids = vulns.map((vuln: unknown) => (isPlainObject(vuln) ? vuln.id : undefined));
  if (!ids.every(isAdvisoryId)) {
    throw malformed();
  }
  const token = result.next_page_token;
  return {ids, nextPageToken: typeof token === 'string' && token !== '' ? token : undefined};
}

function severityOf(id: string, found: Record<string, unknown>): AdvisorySeverity {
  if (id.startsWith(MALWARE_ID_PREFIX)) {
    return ADVISORY_SEVERITY.critical;
  }
  const label = isPlainObject(found.database_specific) ? found.database_specific.severity : undefined;
  return (typeof label === 'string' && SEVERITY_BY_LABEL[label.toUpperCase()]) || ADVISORY_SEVERITY.unknown;
}

/** Runs `work` over every item with at most MONITORING_CONCURRENCY in flight, keeping the order of results. */
export async function mapWithLimit<T, R>(items: T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index]);
    }
  }
  await Promise.all(Array.from({length: Math.min(MONITORING_CONCURRENCY, items.length)}, worker));
  return results;
}
