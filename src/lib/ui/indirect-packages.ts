import type {IndirectAdvisory, IndirectPackage, IndirectSummary} from './api-client';
import {CHECK_ERROR_LABEL, NOT_CHECKED_YET} from './copy';
import {timeAgo} from './register-view';

/**
 * [130] The words of the Dependencies tab's Indirect section: what the lockfile installs besides the direct
 * dependencies, the ones at risk first, each with the direct packages that bring it in.
 */

/** Shown instead of a count while no lockfile has given the indirect packages: a gap, never "none". */
export const INDIRECT_GAP = 'Indirect packages need a lockfile: package-lock.json (npm 7 or later), npm-shrinkwrap.json, pnpm-lock.yaml, yarn.lock or bun.lock';

/**
 * "312 indirect packages read from the lockfile · read 2 days ago · 2 at risk", then what OSV has not answered for
 * ("4 not checked yet", "check failed for 3; will retry"), so unknown never reads as a pass; or the gap.
 */
export function indirectLine(summary: IndirectSummary, now: Date): string {
  if (summary.readAt === null) {
    return INDIRECT_GAP;
  }
  const count = `${summary.count} indirect ${summary.count === 1 ? 'package' : 'packages'} read from the lockfile`;
  return [
    count,
    `read ${timeAgo(summary.readAt, now)}`,
    ...(summary.atRisk > 0 ? [`${summary.atRisk} at risk`] : []),
    ...(summary.notChecked > 0 ? [`${summary.notChecked} ${NOT_CHECKED_YET.toLowerCase()}`] : []),
    ...(summary.failed > 0 ? [`check failed for ${summary.failed}; will retry`] : []),
  ].join(' · ');
}

/**
 * What an indirect package with no advisory listed says: "No advisories" only once OSV has answered for it (checked, no
 * check error); otherwise that its check failed, or that it is not checked yet, as for a direct package.
 */
export function noAdvisoriesWords(item: Pick<IndirectPackage, 'checkedAt' | 'checkError'>): string {
  if (item.checkError !== null) {
    return CHECK_ERROR_LABEL[item.checkError];
  }
  return item.checkedAt ? 'No advisories' : NOT_CHECKED_YET;
}

/** "via express", "via express, pg and 3 more"; null when no direct runtime package brings it in. */
export function viaWords(item: Pick<IndirectPackage, 'via' | 'viaCount'>): string | null {
  if (item.via.length === 0) {
    return null;
  }
  const more = item.viaCount - item.via.length;
  const names = more > 0 ? [...item.via, `${more} more`] : item.via;
  const listed = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
  return `via ${listed}`;
}

/** What fixes one advisory: "fixed in 2.6.10", or that OSV lists no fixed version. */
export function fixWords(advisory: Pick<IndirectAdvisory, 'fixedVersion'>): string {
  return advisory.fixedVersion ? `fixed in ${advisory.fixedVersion}` : 'no fixed version listed';
}

/** The tab label's at-risk count: direct packages at risk, plus indirect ones a counted advisory (Critical, High or unrated) puts at risk. */
export function atRiskCount(directAtRisk: number, summary: IndirectSummary): number {
  return directAtRisk + summary.atRisk;
}
