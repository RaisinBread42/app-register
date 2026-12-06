import {
  ADVISORY_SEVERITIES,
  ADVISORY_SEVERITY,
  APP_KIND,
  DISCOVERY_MAX_REPOSITORIES,
  HEALTH_ATTENTION_BELOW,
  HEALTH_CRITICAL_BELOW,
  HEALTH_MAX_SCORE,
  HEALTH_STATUS,
  MATCH_STATUS,
  NOTICE_CATEGORY,
  OPEN_MATCH_STATUSES,
  PACKAGE_STATE,
  SOURCE_PROVIDER,
  type HealthStatus,
  type PackageState,
  type SourceProvider,
} from '@/lib/constants';
import type {Advisory, AppDetail, Dependency, NotAffected, PackageFile, Repository, RepositoryChoice, RepositoryChoices} from './api-client';
import {BUN_BINARY_ADVICE, ENVIRONMENT_LABEL, HEALTH_STATUS_VARIANT, MATCH_STATUS_LABEL, NOT_CHECKED_YET, type StatusVariant} from './copy';
import {isCodeFixable} from './fix-instructions';
import type {InboxRow} from './notice-inbox';
import {checkTimes, checkTimesLine, countingAdvisories, formatDate, handRecordedAdvisories, statusNote, timeAgo, worstAdvisoriesFirst} from './register-view';

/**
 * [77] The application page's display rules, as the approved mockup shows them: what the hero says first, how fresh the
 * page is, the About card's values, and the Dependencies tab's order and status. Display only; the API keeps the rules.
 */

const notCheckedYet = NOT_CHECKED_YET.toLowerCase();
const isOpen = (row: InboxRow) => OPEN_MATCH_STATUSES.includes(row.match.status);

/** The hero's bold line: "Fix xlsx first" when a code change fixes the top notice, otherwise that notice's title. */
export function firstToFix({notice, match}: InboxRow): string {
  return isCodeFixable(notice) && match.component ? `Fix ${match.component} first` : notice.title;
}

/**
 * "checked 4 min ago": when the stalest source this app records last answered, so an old reading is never hidden behind
 * a fresh one (spec §8). When one of them has never answered, each says its own; "not checked yet" when none is recorded.
 */
export function checkedAgo(app: Pick<AppDetail, 'dependencies' | 'hosting'>, now: Date): string {
  const times = checkTimes(app);
  const recorded = [...(app.dependencies.length ? [times.dependencies] : []), ...(app.hosting.length ? [times.hosting] : [])];
  if (recorded.length === 0) return notCheckedYet;
  const answered = recorded.filter((time): time is string => time !== null).sort();
  return answered.length === recorded.length ? `checked ${timeAgo(answered[0], now)}` : `checked: ${checkTimesLine(app)}`;
}

/** The hero's foot: "8 of 8 items checked · checked 4 min ago" (spec §8 coverage), or that nothing can be checked yet. */
export function checkedCoverageLine(app: Pick<AppDetail, 'dependencies' | 'hosting' | 'health'>, now: Date): string {
  const {checked, total} = app.health.coverage;
  return total > 0 ? `${checked} of ${total} ${total === 1 ? 'item' : 'items'} checked · ${checkedAgo(app, now)}` : 'Nothing recorded can be checked yet';
}

/** A Needs attention row's meta: "GHSA-4r6h-8v6p-xvw6 · OSV · found 20 min ago", and "Reviewing" once someone is on it. */
export function attentionMeta({notice, match}: InboxRow, now: Date): string {
  const reviewing = match.status === MATCH_STATUS.reviewing ? MATCH_STATUS_LABEL[match.status] : null;
  return [notice.externalId, notice.sourceName, `found ${timeAgo(match.firstSeenAt, now)}`, reviewing].filter(Boolean).join(' · ');
}

/**
 * The colour of a deduction's points: the state that deduction alone would put a full score in (red below the critical
 * line, amber below healthy), so "−40" reads red and "−4" stays quiet.
 */
export function deductionTone(points: number): StatusVariant {
  const alone = HEALTH_MAX_SCORE - points;
  const status: HealthStatus = alone < HEALTH_CRITICAL_BELOW ? HEALTH_STATUS.critical : alone < HEALTH_ATTENTION_BELOW ? HEALTH_STATUS.attention : HEALTH_STATUS.na;
  return HEALTH_STATUS_VARIANT[status];
}

/** "Production, staging": the environments in sentence case, or null when none is recorded. */
export function environmentsLine(app: Pick<AppDetail, 'environments'>): string | null {
  const labels = app.environments.map((environment, index) => (index === 0 ? ENVIRONMENT_LABEL[environment] : ENVIRONMENT_LABEL[environment].toLowerCase()));
  return labels.length ? labels.join(', ') : null;
}

/** "Runs on": each hosting row ("Azure App Service · uksouth"), then where it runs in the owner's words. */
export function runsOn(app: Pick<AppDetail, 'hosting' | 'runtimeLocation'>): string[] {
  const hosting = app.hosting.map((row) => [`${row.provider} ${row.service}`, row.region].filter(Boolean).join(' · '));
  return app.runtimeLocation ? [...hosting, app.runtimeLocation] : hosting;
}

/** A repository link's text without its scheme: "git.example.com/acme/portal". */
export function repositoryLabel(url: string): string {
  return url.replace(/^https?:\/\//, '');
}

/** [113] One option of the Repository field, as the Typeahead takes it; `auxiliaryData` is what linking it sends. */
export type RepositoryChoiceItem = {id: string; label: string; auxiliaryData: RepositoryChoice};

/** [113] The Repository field's options: `owner/repository` on GitHub, `project/repository` on Azure DevOps. */
export function repositoryChoiceItems(choices: RepositoryChoice[]): RepositoryChoiceItem[] {
  return choices.map((choice) => {
    const label = `${choice.project ?? choice.owner}/${choice.name}`;
    return {id: label, label, auxiliaryData: choice};
  });
}

/**
 * [42][113] What "Link and read" links: the repository picked from the list, else the name as typed (GitHub
 * `owner/repository`, Azure DevOps `organization/project/repository`); null until a typed name is complete.
 */
export function repositoryToLink(provider: SourceProvider, picked: RepositoryChoice | null, typed: string): {owner: string; project?: string; name: string} | null {
  if (picked) {
    return {owner: picked.owner, project: picked.project ?? undefined, name: picked.name};
  }
  const isAzure = provider === SOURCE_PROVIDER.azureDevOps;
  const parts = typed.split('/').map((part) => part.trim());
  const [owner, project, name] = isAzure ? parts : [parts[0], undefined, parts[1]];
  const isComplete = Boolean(owner && name && (!isAzure || project)) && parts.length === (isAzure ? 3 : 2);
  return isComplete ? {owner, project, name} : null;
}

const REPOSITORY_NAME_FORMAT: Record<SourceProvider, string> = {
  [SOURCE_PROVIDER.github]: 'owner/repository',
  [SOURCE_PROVIDER.azureDevOps]: 'organization/project/repository',
};

/**
 * [113] What the Repository field says about a typed name: the format to type it in (under the label, with a list or
 * without), and, when nothing listed matches, whether Link and read uses the name as typed or how to type it instead.
 */
export function repositoryNameHints(provider: SourceProvider, typed: string, isListed: boolean): {description: string; emptyText: string} {
  const format = REPOSITORY_NAME_FORMAT[provider];
  const asTyped = isListed ? 'No listed repository matches: Link and read uses the name as typed' : 'Link and read uses the name as typed';
  return {
    description: isListed ? `Pick one from the list, or type ${format}` : `Type ${format}`,
    emptyText: repositoryToLink(provider, null, typed) ? asTyped : `Type ${format}`,
  };
}

/** [113] What the Repository field says about a list that stopped at [84]'s cap; null when it holds every repository. */
export function repositoryListNote(choices: RepositoryChoices): string | null {
  if (!choices.isCapped) {
    return null;
  }
  const all = choices.total === null ? `more than ${DISCOVERY_MAX_REPOSITORIES}` : String(choices.total);
  return `Only the first ${DISCOVERY_MAX_REPOSITORIES} of ${all} repositories are listed: type the name if yours is not among them.`;
}

/** The About card's Contract: its renewal and notice deadline, "None: built in-house" for an in-house app with neither, or null. */
export function contractLine(app: Pick<AppDetail, 'kind' | 'contract' | 'renewalDate' | 'noticeDeadline'>): string | null {
  const renewal = app.contract?.renewalDate ?? app.renewalDate;
  const deadline = app.contract?.cancellationDeadline ?? app.noticeDeadline;
  if (renewal && deadline) return `Renews ${formatDate(renewal)} · notice deadline ${formatDate(deadline)}`;
  if (renewal) return `Renews ${formatDate(renewal)}`;
  if (deadline) return `Notice deadline ${formatDate(deadline)}`;
  return app.kind === APP_KIND.inHouse ? 'None: built in-house' : null;
}

// [129] An advisory marked Not affected on the version in use does not put the package at risk.
const hasAdvisories = (dependency: Dependency) => countingAdvisories(dependency).length > 0 || handRecordedAdvisories(dependency).length > 0;

/** The open notices on one package that a code change can fix: what its "Copy fix instructions" copies (#119). */
export function packageFixRows(rows: InboxRow[], name: string): InboxRow[] {
  return rows.filter((row) => row.match.component === name && isOpen(row) && isCodeFixable(row.notice));
}

/** At risk: a package with known advisories (found or recorded by hand), or with an open end-of-support notice. */
export function isPackageAtRisk(dependency: Dependency, rows: InboxRow[]): boolean {
  return hasAdvisories(dependency) || rows.some((row) => row.match.component === dependency.name && isOpen(row) && row.notice.category === NOTICE_CATEGORY.lifecycle);
}

/** What a package's Status cell says. A reading that is stale, failed or not taken yet is never "Up to date" (spec §8). */
export function packageState(dependency: Dependency): PackageState {
  if (hasAdvisories(dependency)) return PACKAGE_STATE.advisories;
  const isCurrent = (dependency.status === HEALTH_STATUS.ok || dependency.status === HEALTH_STATUS.attention) && statusNote(dependency) === null;
  if (!isCurrent) return PACKAGE_STATE.check;
  // [129] A registry latest older than the version in use is no upgrade target.
  if (dependency.latestVersion !== null && dependency.latestVersion !== dependency.currentVersion && !dependency.isNewerThanLatest) return PACKAGE_STATE.updateAvailable;
  return dependency.status === HEALTH_STATUS.ok ? PACKAGE_STATE.upToDate : PACKAGE_STATE.check;
}

/** Most at risk first: the worst advisory (critical first), then the package's own status, then by name. */
const STATUS_RISK: HealthStatus[] = [HEALTH_STATUS.critical, HEALTH_STATUS.attention, HEALTH_STATUS.stale, HEALTH_STATUS.na, HEALTH_STATUS.ok];

function worstAdvisory(dependency: Dependency): number {
  const severities = [...countingAdvisories(dependency).map((advisory) => advisory.severity), ...handRecordedAdvisories(dependency).map(() => ADVISORY_SEVERITY.unknown)];
  return Math.min(ADVISORY_SEVERITIES.length, ...severities.map((severity) => ADVISORY_SEVERITIES.indexOf(severity)));
}

export function riskiestPackagesFirst(dependencies: Dependency[]): Dependency[] {
  return [...dependencies].sort(
    (a, b) => worstAdvisory(a) - worstAdvisory(b) || STATUS_RISK.indexOf(a.status) - STATUS_RISK.indexOf(b.status) || a.name.localeCompare(b.name),
  );
}

/** [129] The Latest cell's note when the registry's latest is older than the version in use, so it never reads as a target. */
export function latestNote(dependency: Pick<Dependency, 'isNewerThanLatest'>): string | null {
  return dependency.isNewerThanLatest ? 'The version in use is newer' : null;
}

/** [129] The advisories found on a package that a person may still mark Not affected, worst first. */
export function markableAdvisories(dependency: Pick<Dependency, 'advisories'>): Advisory[] {
  return worstAdvisoriesFirst(countingAdvisories(dependency));
}

/** [129] A Not affected reason's length as the server counts it: trimmed, in whole characters (an emoji is one). */
export function reasonLength(reason: string): number {
  return [...reason.trim()].length;
}

export type NotAffectedNote = {advisory: Advisory; record: NotAffected; text: string};

/**
 * [129] Each Not affected record on a package, as its Status cell reads it: one in force gives the advisory, who and when,
 * then the reason (so a clamped line never hides who and when); one recorded for another version or another package name
 * has lapsed, and the advisory counts again.
 */
export function notAffectedNotes(dependency: Pick<Dependency, 'name' | 'advisories'>): NotAffectedNote[] {
  return dependency.advisories.flatMap((advisory) => {
    const record = advisory.notAffected;
    if (!record) return [];
    const changed = record.packageName === dependency.name ? 'version changed' : 'package changed';
    const text = record.isApplying
      ? `${advisory.id}: ${record.decidedBy}, ${formatDate(record.decidedAt)}: ${record.reason}`
      : `${advisory.id}: marked Not affected on ${record.packageName} ${record.version}, lapsed: ${changed}`;
    return [{advisory, record, text}];
  });
}

/**
 * The Dependencies tab's header: "14 packages from package-lock.json · read 2 days ago · checked 4 min ago". [132] The
 * file and time are the last package file read (an import or a repository read); before [132] only a repository named them.
 */
export function packagesLine(dependencies: Dependency[], repository: Repository | null, packageFile: PackageFile | null, now: Date): string {
  const count = `${dependencies.length} ${dependencies.length === 1 ? 'package' : 'packages'}`;
  const read = packageFile ? {file: packageFile.file, at: packageFile.readAt} : repository?.manifestFile ? {file: repository.manifestFile, at: repository.syncedAt} : null;
  const source = read ? [`${count} from ${read.file}`, ...(read.at ? [`read ${timeAgo(read.at, now)}`] : [])] : [count];
  const checked = checkTimes({dependencies, hosting: []}).dependencies;
  return [...source, checked ? `checked ${timeAgo(checked, now)}` : notCheckedYet].join(' · ');
}

/** [132] One thing the last package file read left aside, as the Dependencies tab warns of it. */
export type PackageFileWarning = {title: string; description: string};

/**
 * [132] What the last package file read left aside: other lockfiles in the repository (the one read was changed most
 * recently), and the projects of a pnpm workspace other than the root one. None when it left nothing aside.
 */
export function packageFileWarnings(packageFile: PackageFile | null): PackageFileWarning[] {
  if (!packageFile) return [];
  const warnings: PackageFileWarning[] = [];
  const others = packageFile.otherLockfiles;
  if (others.length > 0) {
    warnings.push({
      title: `${others.length === 1 ? 'Two' : others.length + 1} lockfiles found: read ${packageFile.file}`,
      description: `${listed(others)} ${others.length === 1 ? 'was' : 'were'} not read. Without "packageManager" in package.json, the lockfile changed most recently is read (package-lock.json when the dates cannot be told). Set "packageManager" to choose.`,
    });
  }
  if (packageFile.binaryLockfiles.length > 0) {
    warnings.push({title: `${listed(packageFile.binaryLockfiles)} was not read`, description: BUN_BINARY_ADVICE});
  }
  const importers = packageFile.unreadImporters;
  if (importers.length > 0) {
    warnings.push({
      title: 'Only the root project of this workspace was read',
      description: `Not read: ${listed(importers)}. Link each project's repository folder to its own application to track it.`,
    });
  }
  return warnings;
}

/** "a", "a and b", "a, b and c". */
function listed(names: string[]): string {
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
}
