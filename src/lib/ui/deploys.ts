import {APP_TAB, CHANGE_KIND, SETTINGS_SECTION, SHORT_COMMIT_LENGTH, UI_QUERY, appRoute, settingsRoute} from '@/lib/constants';
import type {DeployDifference, DeployFact, DeployReport, LastDeployedSummary} from './api-client';
import {factWords} from './changes';
import {timeAgo} from './register-view';

/** [128] The words of the Deploys tab and of "Last deployed" on the application page, kept out of the components. */

const NO_PACKAGE_CHANGES = 'No package changes';

/** "2 added · 1 changed", "No package changes", or "No package changes · 1 notice resolved". */
export function changesSummary(changes: DeployReport['changes']): string {
  const packages = [
    {count: changes.added, word: 'added'},
    {count: changes.removed, word: 'removed'},
    {count: changes.changed, word: 'changed'},
  ]
    .filter(({count}) => count > 0)
    .map(({count, word}) => `${count} ${word}`);
  const notices = changes.noticesResolved > 0 ? [`${changes.noticesResolved} ${changes.noticesResolved === 1 ? 'notice' : 'notices'} resolved`] : [];
  return [...(packages.length ? packages : [NO_PACKAGE_CHANGES]), ...notices].join(' · ');
}

/** "Differs from production in 2 packages": what another environment's deploy ran instead; null when nothing differs. */
export function differencesLine(count: number): string | null {
  return count > 0 ? `Differs from production in ${count} ${count === 1 ? 'package' : 'packages'}` : null;
}

/**
 * "Last deployed: production 3 days ago · uat 2 h ago and 3 more" (production first, then the most recent, as the API
 * lists them), or that none was reported.
 */
export function lastDeployedLine({lastDeployed, moreEnvironments}: LastDeployedSummary, now: Date): string {
  const each = lastDeployed.map((row) => `${row.environment} ${timeAgo(row.receivedAt, now)}`);
  const more = moreEnvironments > 0 ? ` and ${moreEnvironments} more` : '';
  return `Last deployed: ${each.length ? each.join(' · ') : 'none reported'}${more}`;
}

/** The first characters of a commit, as the tab shows it; the copy button copies all of it. */
export function shortCommit(commit: string): string {
  return commit.slice(0, SHORT_COMMIT_LENGTH);
}

/** How many of the report's facts or differences are not listed with it: a big deploy lists only its first ones. */
export function unlistedFactCount(report: Pick<DeployReport, 'changes' | 'facts' | 'differencesFromProduction'>): number {
  const {added, removed, changed, noticesResolved} = report.changes;
  const {count, packages} = report.differencesFromProduction;
  return Math.max(0, added + removed + changed + noticesResolved - report.facts.length) + Math.max(0, count - packages.length);
}

/** One fact for its code chip: "added twilio 5.3.0", "removed moment", "xlsx 0.20.3 → 0.20.4", "resolved GHSA-… in xlsx". */
export function deployFactWords(fact: DeployFact): {verb: string | null; code: string} {
  if (fact.kind === CHANGE_KIND.noticeResolved) {
    return {verb: 'resolved', code: `${fact.notice?.externalId ?? fact.notice?.title ?? 'a notice'} in ${fact.subject}`};
  }
  return factWords(fact);
}

/**
 * One difference from production for its code chip: "runs express 5.0.0 · production 4.21.2", "not in production:
 * zod 3.23.8", "production also has: moment 2.29.4". Never added, removed or changed: that deploy changed nothing.
 */
export function differenceWords(difference: DeployDifference): {lead: string; code: string; tail: string | null} {
  const {name, version, productionVersion} = difference;
  if (version === null) {
    return {lead: 'production also has:', code: productionVersion ? `${name} ${productionVersion}` : name, tail: null};
  }
  if (productionVersion === null) {
    return {lead: 'not in production:', code: `${name} ${version}`, tail: null};
  }
  return {lead: 'runs', code: `${name} ${version}`, tail: `· production ${productionVersion}`};
}

/** The Deploys tab, from the newest report, or from the report before `before` (an older page). */
export function deploysHref(appId: string, before?: string): string {
  const query = new URLSearchParams({[UI_QUERY.tab]: APP_TAB.deploys, ...(before ? {[UI_QUERY.before]: before} : {})});
  return `${appRoute(appId)}?${query}`;
}

/**
 * The empty Deploys tab: where to set up a pipeline's deploy step (Settings › Sources and syncing › Sync on every deploy).
 * Only an Admin sees that section, so a Member is told to ask one; an archived application takes no reports, so no one
 * is sent there.
 */
export function noDeploysWords(isArchived: boolean, isAdmin: boolean): {title: string; description: string; settingsHref: string | null} {
  const title = 'No deploys reported';
  if (isArchived) {
    return {title, description: 'No deploy was reported before it was archived. An archived application takes no deploy reports.', settingsHref: null};
  }
  if (!isAdmin) {
    return {title, description: 'Ask an Admin to add a deploy step: Settings › Sources and syncing › Sync on every deploy. Each deploy then shows here with what it changed.', settingsHref: null};
  }
  return {
    title,
    description: 'Add a step after its deploy, from Settings › Sources and syncing › Sync on every deploy. Each deploy then shows here with what it changed.',
    settingsHref: settingsRoute(SETTINGS_SECTION.sources),
  };
}
