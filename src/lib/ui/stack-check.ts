import {ADVISORY_SEVERITY, ROUTES, STACK_CHECK_FINDING, UI_QUERY, type AdvisorySeverity} from '@/lib/constants';
import type {StackCheck, StackCheckPackage, StackFinding} from './api-client';
import {formatDate, timeAgo} from './register-view';

/**
 * [91] What the free stack check page says about a result, in words: the count of things to fix, one row per finding
 * (what it is, why, what to do, and its source), and a quiet line for the packages with nothing to fix.
 */

export type BadgeVariant = 'error' | 'red' | 'warning' | 'neutral';

/** `place`: the advisory id, or the package or `engines.node` and its version; the source's name links to its page. */
export type FindingRow = {key: string; badge: string; variant: BadgeVariant; title: string; detail: string; place: string; sourceName: string; sourceUrl: string; checked: string};

const SEVERITY_WORD: Record<AdvisorySeverity, {badge: string; variant: BadgeVariant}> = {
  [ADVISORY_SEVERITY.critical]: {badge: 'Critical', variant: 'error'},
  [ADVISORY_SEVERITY.high]: {badge: 'High', variant: 'red'},
  [ADVISORY_SEVERITY.medium]: {badge: 'Medium', variant: 'warning'},
  [ADVISORY_SEVERITY.low]: {badge: 'Low', variant: 'neutral'},
  [ADVISORY_SEVERITY.unknown]: {badge: 'Unrated', variant: 'neutral'},
};

const SOURCE_NAME = {
  [STACK_CHECK_FINDING.advisory]: 'OSV.dev',
  [STACK_CHECK_FINDING.endOfSupport]: 'endoflife.date',
  [STACK_CHECK_FINDING.outdated]: 'npm',
} as const;

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
/** An advisory's summary as a sentence: OSV summaries often have no closing full stop. */
const sentence = (text: string | null) => (!text ? '' : text.endsWith('.') ? text : `${text}.`);

/** The share link of a result, on the address people reach the register at. */
export function shareUrl(origin: string, token: string): string {
  return `${origin}${ROUTES.checkResult}/${token}`;
}

/** Where "Keep watching this, free" leads: sign-in (or sign-up) first when signed out, then back here to keep it. */
export function keepUrl(token: string): string {
  return `${ROUTES.checkKeep}?${new URLSearchParams({[UI_QUERY.result]: token})}`;
}

/** "harbour-bookings · 4 packages and 1 runtime checked". */
export function checkedLine(check: StackCheck): string {
  const packages = plural(check.packages.length, 'package', 'packages');
  const what = check.nodeVersion ? `${packages} and 1 runtime checked` : `${packages} checked`;
  return check.projectName ? `${check.projectName} · ${what}` : what;
}

/** "1 critical advisory · 2 past end of support · 1 a major version behind", or the calm words when there is nothing. */
export function findingsSummary(check: StackCheck): string {
  const count = (kind: StackFinding['kind']) => check.findings.filter((finding) => finding.kind === kind);
  const advisories = count(STACK_CHECK_FINDING.advisory);
  const critical = advisories.filter((finding) => finding.severity === ADVISORY_SEVERITY.critical).length;
  const parts = [
    critical > 0 ? plural(critical, 'critical advisory', 'critical advisories') : '',
    advisories.length > critical ? plural(advisories.length - critical, critical > 0 ? 'other advisory' : 'advisory', critical > 0 ? 'other advisories' : 'advisories') : '',
    count(STACK_CHECK_FINDING.endOfSupport).length > 0 ? `${count(STACK_CHECK_FINDING.endOfSupport).length} past end of support` : '',
    count(STACK_CHECK_FINDING.outdated).length > 0 ? `${count(STACK_CHECK_FINDING.outdated).length} a major version behind` : '',
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : 'No known advisories, nothing past end of support';
}

/** One row per finding, worst first, each explained before its source. */
export function findingRows(check: StackCheck, now: Date): FindingRow[] {
  const checked = `checked ${timeAgo(check.checkedAt, now)}`;
  return check.findings.map((finding, index) => {
    const name = finding.label ?? finding.subject;
    const base = {key: `${index}`, sourceName: SOURCE_NAME[finding.kind], sourceUrl: finding.sourceUrl, checked};
    if (finding.kind === STACK_CHECK_FINDING.advisory) {
      const severity = SEVERITY_WORD[finding.severity ?? ADVISORY_SEVERITY.unknown];
      const update = finding.latestVersion ? `Update to ${finding.subject} ${finding.latestVersion} or the first fixed version.` : 'Update to a fixed version.';
      return {
        ...base,
        ...severity,
        title: `${finding.subject} ${finding.version} has ${finding.severity === ADVISORY_SEVERITY.unknown ? 'an unrated' : `a ${severity.badge.toLowerCase()}`} security advisory`,
        detail: [sentence(finding.summary), update].filter(Boolean).join(' '),
        place: finding.advisoryId ?? finding.subject,
      };
    }
    if (finding.kind === STACK_CHECK_FINDING.endOfSupport) {
      return {
        ...base,
        badge: 'Past end of support',
        variant: 'red',
        title: `${name} ${finding.version} is past end of support`,
        detail: `Support ended on ${formatDate(finding.endOfSupportOn ?? '')}: no more security fixes. Plan the upgrade to a supported release.`,
        place: finding.label ? `${finding.subject} ${finding.version}` : finding.subject,
      };
    }
    return {
      ...base,
      badge: 'Outdated',
      variant: 'warning',
      title: `${finding.subject} ${finding.version} is a major version behind`,
      detail: `The latest is ${finding.latestVersion}. Older major versions stop getting fixes first.`,
      place: `${finding.subject} ${finding.version}`,
    };
  });
}

/** Most packages named in the quiet line; more are counted instead. */
const QUIET_NAMES_MAX = 3;

/**
 * "express 4.21.2 and twilio 5.3.0: no known issues", then the packages with only low advisories, those written as a
 * range (not matched to advisories), and those the public registry does not know. Empty when there is nothing to say.
 */
export function quietLine(check: StackCheck): string {
  const flagged = new Set(check.findings.map((finding) => finding.subject));
  const quiet = check.packages.filter((pkg) => pkg.isOnNpm && !flagged.has(pkg.name));
  const unknown = check.packages.filter((pkg) => !pkg.isOnNpm).length;
  return [
    namedPart(quiet.filter((pkg) => pkg.isVersionChecked && !pkg.hasLowAdvisories), 'no known issues'),
    namedPart(quiet.filter((pkg) => pkg.hasLowAdvisories), 'low advisories only (not counted)'),
    namedPart(quiet.filter((pkg) => !pkg.isVersionChecked), 'version range, not checked'),
    unknown > 0 ? `${plural(unknown, 'package is', 'packages are')} not on the public npm registry, so not checked` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** "express 4.21.2 and twilio 5.3.0: <what>", or "5 other packages: <what>" past QUIET_NAMES_MAX; empty for none. */
function namedPart(packages: StackCheckPackage[], what: string): string {
  if (packages.length === 0) {
    return '';
  }
  if (packages.length > QUIET_NAMES_MAX) {
    return `${plural(packages.length, 'other package', 'other packages')}: ${what}`;
  }
  const names = packages.map((pkg) => `${pkg.name} ${pkg.version}`);
  return `${names.slice(0, -1).join(', ')}${names.length > 1 ? ' and ' : ''}${names.at(-1)}: ${what}`;
}
