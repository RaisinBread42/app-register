import {
  ADVISORY_SEVERITIES,
  DEPENDENCY_CHECK_ERROR,
  END_OF_SUPPORT_SOON_DAYS,
  ENTERED_NOTICE_DIMENSION,
  HEALTH_DIMENSIONS,
  HEALTH_STATUS,
  INCIDENT_IMPACT,
  INCIDENT_SCOPE,
  MS_PER_DAY,
  SCORING_VERSION,
  type HealthDimension,
} from "@/lib/constants";
import type {
  Advisory,
  AppDetail,
  ContractSummary,
  Deduction,
  Dependency,
  Health,
  Hosting,
  HostingIncident,
} from "./api-client";
import { isLocalVersion } from "@/lib/services/package-versions";
import { CHECK_ERROR_LABEL, CHECK_FAILED, LOCAL_PACKAGE_NOTE, DIMENSION_NAME, NO_SCORE_TITLE, NOT_CHECKED_YET, NOT_MONITORED, healthVerdict } from "./copy";

/**
 * Display-only shaping of data the pages already loaded: dates, statuses,
 * check notes and short lists. No business rules; those stay in the API.
 */

/** Advisory ids recorded by hand that monitoring did not find under any of its ids. */
export function handRecordedAdvisories(dependency: Dependency): string[] {
  const found = new Set(
    dependency.advisories
      .flatMap((advisory) => [advisory.id, ...advisory.aliases])
      .map((id) => id.toUpperCase()),
  );
  return dependency.vulnerabilities.filter((id) => !found.has(id.toUpperCase()));
}

/** [129] A found advisory whose Not affected record applies to the version in use counts nowhere. */
export function isNotAffected(advisory: Advisory): boolean {
  return advisory.notAffected?.isApplying === true;
}

/** [129] The found advisories that count: every one but those marked Not affected on the version in use. */
export function countingAdvisories(dependency: Pick<Dependency, "advisories">): Advisory[] {
  return dependency.advisories.filter((advisory) => !isNotAffected(advisory));
}

/** Advisories with the most severe first (critical, high, medium, low, unrated). */
export function worstAdvisoriesFirst<T extends Advisory>(advisories: T[]): T[] {
  const rank = (advisory: Advisory) => ADVISORY_SEVERITIES.indexOf(advisory.severity);
  return [...advisories].sort((a, b) => rank(a) - rank(b));
}

/**
 * The note beside a dependency's status pill: why its last check gave no full
 * answer, or that it has not been checked yet. Null when there is nothing to add.
 */
export function statusNote(dependency: Dependency): string | null {
  if (isLocalVersion(dependency.currentVersion)) {
    return LOCAL_PACKAGE_NOTE;
  }
  if (dependency.checkError) {
    return CHECK_ERROR_LABEL[dependency.checkError];
  }
  return dependency.status === HEALTH_STATUS.na ? NOT_CHECKED_YET : null;
}

/** The most recent complete check (registry and advisories) among an app's dependencies, as YYYY-MM-DD, or null. */
export function lastChecked(dependencies: Dependency[]): string | null {
  const dates = dependencies.flatMap((dependency) => dependency.checkedAt ?? []).sort();
  return dates.at(-1)?.slice(0, 10) ?? null;
}

/** The first hosting row as "Provider Service", or null when none is recorded. */
export function primaryHosting(hosting: Hosting[]): string | null {
  const first = hosting[0];
  return first ? `${first.provider} ${first.service}` : null;
}

/** Up to two capital letters for an application's icon: "Customer Portal" → "CP", "Slack" → "S". */
export function appInitials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((word) => /^\p{L}/u.test(word));
  const letters =
    words.length > 1
      ? words.slice(0, 2).map((word) => word[0])
      : [words[0]?.[0] ?? ""];
  return letters.join("").toUpperCase();
}

/** Icon colours from the prototype's palette, picked by name so an app keeps its colour. */
export const APP_ICON_COLORS = [
  "blue",
  "gray",
  "pink",
  "green",
  "orange",
  "purple",
] as const;
export type AppIconColor = (typeof APP_ICON_COLORS)[number];

export function appIconColor(name: string): AppIconColor {
  let hash = 0;
  for (const char of name) {
    hash = (hash * 31 + char.charCodeAt(0)) % 997;
  }
  return APP_ICON_COLORS[hash % APP_ICON_COLORS.length];
}

const DATE_FORMAT = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** "2026-12-12" → "12 Dec 2026", as the prototype shows dates. */
export function formatDate(iso: string): string {
  return DATE_FORMAT.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));
}

const DATE_TIME_FORMAT = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

/** "2026-11-22T22:40:00Z" → "22 Nov 2026, 22:40 UTC". */
export function formatDateTime(iso: string): string {
  return `${DATE_TIME_FORMAT.format(new Date(iso))} UTC`;
}

/**
 * [77] How long ago, as the mockups say it: "just now", "4 min ago", "2 h ago", "yesterday", "3 days ago", then the date.
 * Pass the page's `now` from the server, so the server and the browser draw the same words.
 */
export function timeAgo(iso: string, now: Date): string {
  const minutes = Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "yesterday";
  return days < 7 ? `${days} days ago` : formatDate(iso);
}

export type StatusTone = "red" | "yellow";

/** The badge next to an end-of-support date: past, or within 90 days of `today` (UTC YYYY-MM-DD); null when further away. */
export function endOfSupportNote(
  endOfSupportOn: string,
  today: string,
): { label: string; tone: StatusTone } | null {
  const days = Math.round(
    (Date.parse(endOfSupportOn) - Date.parse(today)) / MS_PER_DAY,
  );
  if (days < 0) {
    return { label: "Past end of support", tone: "red" };
  }
  if (days > END_OF_SUPPORT_SOON_DAYS) {
    return null;
  }
  if (days === 0) {
    return { label: "EOS today", tone: "yellow" };
  }
  return { label: `EOS in ${days} ${days === 1 ? "day" : "days"}`, tone: "yellow" };
}

/** "12", "Node.js 18" or "12 · Node.js 18": what version of what a hosting row runs. */
export function hostingVersion(hosting: Hosting): string | null {
  const runtime = [hosting.runtime, hosting.runtimeVersion]
    .filter(Boolean)
    .join(" ");
  return [hosting.version, runtime].filter(Boolean).join(" · ") || null;
}

export type IncidentRow = HostingIncident & {
  key: string;
  /** The hosting rows it reaches, e.g. "Azure App Service, Azure Storage". */
  affects: string;
  kind: { label: string; tone: StatusTone };
};

/** An app's open incidents, each once, with the hosting rows it reaches. Outages first. */
export function openIncidents(hosting: Hosting[]): IncidentRow[] {
  const rows = new Map<string, IncidentRow>();
  for (const row of hosting) {
    for (const incident of row.incidents) {
      const key = `${incident.url} ${incident.title}`;
      const name = `${row.provider} ${row.service}`;
      const known = rows.get(key);
      rows.set(key, {
        ...incident,
        key,
        affects: known ? `${known.affects}, ${name}` : name,
        kind: known?.kind === OUTAGE ? OUTAGE : incidentKind(incident),
      });
    }
  }
  return [...rows.values()].sort(
    (a, b) =>
      Number(b.kind === OUTAGE) - Number(a.kind === OUTAGE) ||
      a.title.localeCompare(b.title),
  );
}

const OUTAGE: IncidentRow["kind"] = { label: "Outage", tone: "red" };

/** Only a major incident the feed ties to the row's own service or region is called an outage. */
function incidentKind(incident: HostingIncident): IncidentRow["kind"] {
  if (
    incident.impact === INCIDENT_IMPACT.major &&
    incident.scope === INCIDENT_SCOPE.service
  ) {
    return OUTAGE;
  }
  if (incident.impact === INCIDENT_IMPACT.maintenance) {
    return { label: "Maintenance", tone: "yellow" };
  }
  return { label: "Notice", tone: "yellow" };
}

/**
 * What a hosting row's status rests on, or null when it is current: the date of the
 * reading still shown when a later check failed (the banner names the sources), a
 * failed check with nothing found (the sources are named), not checked yet, or
 * nothing about it is monitored.
 */
export function hostingStatusReason(hosting: Hosting): string | null {
  if (hosting.healthError) {
    return hosting.lastGoodCheckAt ? `Found on ${formatDate(hosting.lastGoodCheckAt)}; the latest check failed` : `Check failed: ${hosting.healthError}`;
  }
  if (hosting.status !== HEALTH_STATUS.na) {
    return null;
  }
  return hosting.isMonitored ? NOT_CHECKED_YET : NOT_MONITORED;
}

/** When the hosting check last ran for any of these rows, or null if it never has. */
export function hostingLastChecked(hosting: Hosting[]): string | null {
  const times = hosting.flatMap((row) => row.healthCheckedAt ?? []).sort();
  return times.at(-1) ?? null;
}

/** The sources the last check could not read, each named once. */
export function checkErrors(hosting: Hosting[]): string[] {
  return [
    ...new Set(hosting.flatMap((row) => row.healthError?.split("; ") ?? [])),
  ];
}

/** Every deduction behind a score, biggest first (the detail page shows the top three, then the rest on request). */
export function allDeductions(health: Health): Deduction[] {
  return Object.values(health.dimensions)
    .flatMap((dimension) => dimension?.deductions ?? [])
    .sort((a, b) => b.points - a.points);
}

export type CheckTimes = {dependencies: string | null; hosting: string | null};

/**
 * When each source last answered for this app, as ISO times, or null: dependencies
 * (a complete registry and advisory check) and hosting (a run every source answered).
 * A failed run never counts as a check, and each source is shown on its own so an old
 * one is not hidden behind a fresh one (spec §8).
 */
export function checkTimes(app: Pick<AppDetail, 'dependencies' | 'hosting'>): CheckTimes {
  const latest = (times: string[]) => times.sort().at(-1) ?? null;
  return {
    dependencies: latest(app.dependencies.flatMap((dependency) => dependency.checkedAt ?? [])),
    hosting: latest(app.hosting.flatMap((row) => row.lastGoodCheckAt ?? [])),
  };
}

/**
 * "Dependencies 28 Nov 2026 · Hosting not checked yet", for what the app has recorded;
 * "check failed" for one whose checks have only failed; "Not checked yet" when nothing is recorded.
 */
export function checkTimesLine(app: Pick<AppDetail, 'dependencies' | 'hosting'>): string {
  const times = checkTimes(app);
  const word = (time: string | null, hasFailed: boolean) => (time ? formatDate(time) : (hasFailed ? CHECK_FAILED : NOT_CHECKED_YET).toLowerCase());
  const dependenciesFailed = app.dependencies.some((dependency) => dependency.checkError === DEPENDENCY_CHECK_ERROR.unavailable);
  const parts = [
    ...(app.dependencies.length ? [`Dependencies ${word(times.dependencies, dependenciesFailed)}`] : []),
    ...(app.hosting.length ? [`Hosting ${word(times.hosting, app.hosting.some((row) => row.healthError !== null))}`] : []),
  ];
  return parts.join(' · ') || NOT_CHECKED_YET;
}

/**
 * What the score covers (spec §8 coverage): the checks behind it, the monitored ones
 * with nothing checked yet, and those not monitored at all.
 */
export function scoreBasis(health: Health): string {
  const dimensions = HEALTH_DIMENSIONS.map((dimension) => ({dimension, health: health.dimensions[dimension]}));
  const isEntered = (dimension: HealthDimension) => (Object.values(ENTERED_NOTICE_DIMENSION) as HealthDimension[]).includes(dimension);
  const names = (entries: typeof dimensions) => entries.map((entry) => DIMENSION_NAME[entry.dimension]);
  // Checks are what a source looks at; licence and pricing ([36]) count only what people entered, never "checks".
  const sources = dimensions.filter((entry) => !isEntered(entry.dimension));
  const checked = names(sources.filter((entry) => entry.health !== null && entry.health.status !== HEALTH_STATUS.na));
  const unchecked = names(sources.filter((entry) => entry.health === null || entry.health.status === HEALTH_STATUS.na));
  const entered = names(dimensions.filter((entry) => isEntered(entry.dimension) && entry.health !== null));
  const notMonitored = names(dimensions.filter((entry) => isEntered(entry.dimension) && entry.health === null));
  const basis = checked.length ? `Based on ${listWords(checked)} (${checked.length} of ${sources.length} checks)` : '';
  const gaps = unchecked.length ? `${checked.length ? '; ' : ''}${checked.length ? listWords(unchecked) : capitalise(listWords(unchecked))} not checked yet` : '';
  const people = entered.length ? ` Also counts what people entered for ${listWords(entered)}.` : '';
  const later = notMonitored.length
    ? ` ${capitalise(listWords(notMonitored))} ${notMonitored.length > 1 ? 'are' : 'is'} not monitored: nothing has been entered for ${notMonitored.length > 1 ? 'them' : 'it'}.`
    : '';
  return `${basis}${gaps}.${people}${later}`;
}

const listWords = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : (words[0] ?? ''));
const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * The word beside a score ([31]): "Stale since 1 Oct 2026" when a source behind it
 * failed on its latest check (never "Healthy"), "Check failed" when a check failed with
 * no good reading before it, "Not monitored" when nothing is checked, else the verdict.
 */
export function healthWord(health: Health): string {
  if (health.score === null) {
    if (health.hasFailedCheck) {
      return CHECK_FAILED;
    }
    // v2: something could be checked but too little has been: unknown, never healthy (spec §8). v1 keeps its word.
    return health.scoringVersion === SCORING_VERSION.v2 && health.coverage.total > 0 ? NO_SCORE_TITLE : NOT_MONITORED;
  }
  if (health.staleSince) {
    // A clean reading says only that it is stale; a worse one keeps its verdict as well.
    const stale = `stale since ${formatDate(health.staleSince)}`;
    return health.status === HEALTH_STATUS.stale ? capitalise(stale) : `${healthVerdict(health.score)}, ${stale}`;
  }
  return healthVerdict(health.score);
}

/** [32] "3 of 4 checked", for a list row beside the score; null when nothing can be checked. */
export function coverageShort(health: Health): string | null {
  return health.coverage.total > 0 ? `${health.coverage.checked} of ${health.coverage.total} checked` : null;
}

/** [32] "Coverage: 3 of 4 monitorable items have a reading", shown beside the score; null when nothing can be checked. */
export function coverageLine(health: Health): string | null {
  const {checked, total} = health.coverage;
  return total > 0 ? `Coverage: ${checked} of ${total} monitorable ${total === 1 ? 'item has' : 'items have'} a reading` : null;
}

/** A score's change from v1 to v2 for the dry run: "+3", "−4", "No change", or "—" when either has no score. */
export function scoreChange(v1: number | null, v2: number | null): string {
  if (v1 === null || v2 === null) {
    return "—";
  }
  const change = v2 - v1;
  if (change === 0) {
    return "No change";
  }
  return change > 0 ? `+${change}` : `−${-change}`;
}

/** [34] How a cancellation deadline was arrived at: set by hand, or the renewal date minus the notice period. */
export function deadlineBasis(contract: Pick<ContractSummary, 'isDeadlineManual' | 'noticePeriodDays'>): string {
  return contract.isDeadlineManual ? "set by hand" : `renewal date minus ${contract.noticePeriodDays} days`;
}
