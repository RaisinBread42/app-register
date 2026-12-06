import {APP_TAB, CHANGE_KIND, SETTINGS_SECTION, SHORT_COMMIT_LENGTH, UI_QUERY, appRoute, settingsRoute} from '@/lib/constants';
import type {DeployFact, DeployReport, LastDeployed} from './api-client';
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

/** "Last deployed: production 3 days ago · uat 2 h ago" (production first, as the API lists them), or that none was reported. */
export function lastDeployedLine(lastDeployed: LastDeployed[], now: Date): string {
  const each = lastDeployed.map((row) => `${row.environment} ${timeAgo(row.receivedAt, now)}`);
  return `Last deployed: ${each.length ? each.join(' · ') : 'none reported'}`;
}

/** The first characters of a commit, as the tab shows it; the copy button copies all of it. */
export function shortCommit(commit: string): string {
  return commit.slice(0, SHORT_COMMIT_LENGTH);
}

/** How many of the report's facts are not listed with it: a big deploy lists only its first ones. */
export function unlistedFactCount(report: Pick<DeployReport, 'changes' | 'facts'>): number {
  const {added, removed, changed, noticesResolved} = report.changes;
  return Math.max(0, added + removed + changed + noticesResolved - report.facts.length);
}

/** One fact for its code chip: "added twilio 5.3.0", "removed moment", "xlsx 0.20.3 → 0.20.4", "resolved GHSA-… in xlsx". */
export function deployFactWords(fact: DeployFact): {verb: string | null; code: string} {
  if (fact.kind === CHANGE_KIND.noticeResolved) {
    return {verb: 'resolved', code: `${fact.notice?.externalId ?? fact.notice?.title ?? 'a notice'} in ${fact.subject}`};
  }
  return factWords(fact);
}

/** The Deploys tab, from the newest report, or from the report before `before` (an older page). */
export function deploysHref(appId: string, before?: string): string {
  const query = new URLSearchParams({[UI_QUERY.tab]: APP_TAB.deploys, ...(before ? {[UI_QUERY.before]: before} : {})});
  return `${appRoute(appId)}?${query}`;
}

/**
 * The empty Deploys tab: where to set up a pipeline's deploy step (Settings › Sources and syncing › Sync on every deploy).
 * An archived application takes no reports, so it is not sent there.
 */
export function noDeploysWords(isArchived: boolean): {title: string; description: string; settingsHref: string | null} {
  if (isArchived) {
    return {title: 'No deploys reported', description: 'No deploy was reported before it was archived. An archived application takes no deploy reports.', settingsHref: null};
  }
  return {
    title: 'No deploys reported',
    description: 'Add a step after its deploy, from Settings › Sources and syncing › Sync on every deploy. Each deploy then shows here with what it changed.',
    settingsHref: settingsRoute(SETTINGS_SECTION.sources),
  };
}
