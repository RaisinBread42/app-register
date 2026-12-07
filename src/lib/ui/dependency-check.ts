import {
  CHANGE_KIND,
  CHECK_NOTICES,
  CHECK_READ_STATUS,
  GITHUB_DEPLOY_READ,
  SHORT_COMMIT_LENGTH,
  STORED_VERSIONS_ORIGIN,
  SYNC_SOURCE_LABEL,
  SYNC_SOURCE_OF_PROVIDER,
  type CheckNoticesStatus,
  type StoredVersionsOrigin,
} from '@/lib/constants';
import {codeLinkRepository} from '@/lib/code-link';
import type {CheckNowChange, DependencyCheck} from './api-client';
import {repositoryLabel} from './app-detail';
import {offRegistryLine} from './off-registry';
import {formatDate} from './register-view';

/**
 * [131] What the Dependencies tab says after Check now, from that request's own answer: what was read, what changed,
 * what it resolved and what is still open, what it could not find out, or that there is nothing to do. Display only;
 * the API worked it out.
 */

export type CheckSection = {heading: string; lines: string[]};

/** The banner's colour: green only when a package file was read, the answer is complete and nothing is open. */
const CHECK_TONE = {clear: 'success', attention: 'warning'} as const;

export type CheckResultView = {
  status: (typeof CHECK_TONE)[keyof typeof CHECK_TONE];
  title: string;
  sections: CheckSection[];
  /** No repository linked: offer the actions that bring current versions (See Source repository, Import package file). */
  isOfferingSources: boolean;
};

/** How many lines one section lists before "and N more". */
export const CHECK_LINES_SHOWN = 8;

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const itOrThem = (count: number) => (count === 1 ? 'it' : 'them');

const STORED_ORIGIN_LABEL: Record<StoredVersionsOrigin, (packages: number) => string> = {
  [STORED_VERSIONS_ORIGIN.deployReport]: (packages) => `${plural(packages, 'package')} from production deploy reports`,
  [STORED_VERSIONS_ORIGIN.repository]: (packages) => `${plural(packages, 'package')} from repository reads`,
  [STORED_VERSIONS_ORIGIN.unknown]: (packages) => `${plural(packages, 'package')} entered by hand or imported from a file: the register does not record which, or when`,
};

function capped(lines: string[]): string[] {
  return lines.length > CHECK_LINES_SHOWN ? [...lines.slice(0, CHECK_LINES_SHOWN), `and ${lines.length - CHECK_LINES_SHOWN} more`] : lines;
}

function storedLines({storedVersions}: DependencyCheck): string[] {
  return storedVersions.map(({origin, packages, at}) => `${STORED_ORIGIN_LABEL[origin](packages)}${at ? ` (latest ${formatDate(at)})` : ''}`);
}

const changeLine = (change: CheckNowChange) =>
  change.kind === CHANGE_KIND.packageAdded ? `${change.name} ${change.to} added` : change.kind === CHANGE_KIND.packageRemoved ? `${change.name} ${change.from} removed` : `${change.name} ${change.from} → ${change.to}`;

/** While production deploys say what runs, the read only added packages: say so, and what it found that shows once deployed. */
function deployLines({productionDeploy, notApplied}: DependencyCheck): string[] {
  if (!productionDeploy) {
    return [];
  }
  const source = `Versions come from production deploys (latest build ${productionDeploy.buildId}, ${formatDate(productionDeploy.receivedAt)}).`;
  return notApplied.length > 0
    ? [`${source} The repository read found these differences, which will show once deployed:`, ...capped(notApplied.map(changeLine))]
    : [`${source} The repository read found no other versions.`];
}

/** [155] What the read found of GitHub's production deploys: the one read (date, short commit), none, no access, or [156] GitHub's rate limit. */
function githubDeployLines({githubDeploy}: DependencyCheck): string[] {
  if (!githubDeploy) {
    return [];
  }
  const {status, deployedAt, commit} = githubDeploy;
  const deploy = deployedAt && commit ? `the production deploy on GitHub of ${formatDate(deployedAt)} (commit ${commit.slice(0, SHORT_COMMIT_LENGTH)})` : '';
  if (status === GITHUB_DEPLOY_READ.read) {
    return [`Read ${deploy}`];
  }
  if (status === GITHUB_DEPLOY_READ.noLockfile) {
    return [`Did not record ${deploy}: its commit has no lockfile`];
  }
  if (status === GITHUB_DEPLOY_READ.failed) {
    return ['Production deploys on GitHub could not be read this time, so none was recorded: Check now again later'];
  }
  if (status === GITHUB_DEPLOY_READ.rateLimited) {
    return ["GitHub's rate limit was reached, so production deploys on GitHub were not read: they will be read next time"];
  }
  return status === GITHUB_DEPLOY_READ.none
    ? ['No successful production deploy on GitHub, so none was recorded']
    : ["The token can't read Deployments, so production deploys on GitHub were not read: give it read-only Deployments access"];
}

/**
 * [143] Why no repository was read, in terms of the Code link (as the page labels it): no connected source can read it,
 * it is not on GitHub or Azure DevOps, or there is none.
 */
function notLinkedLine(codeUrl: string | null): string {
  const stored = 'checked the versions stored, which may be out of date.';
  if (!codeUrl) {
    return `No Code link: ${stored} Add the Code link in Edit details.`;
  }
  const label = repositoryLabel(codeUrl);
  return codeLinkRepository(codeUrl)
    ? `No connected source can read the Code link ${label}: ${stored} Connect it in Settings › Sources and syncing.`
    : `The Code link ${label} is not on GitHub or Azure DevOps: ${stored} Add its GitHub or Azure DevOps address as the Code link in Edit details.`;
}

function whatWasRead(check: DependencyCheck, codeUrl: string | null): string[] {
  const {read} = check;
  const host = read.provider ? SYNC_SOURCE_LABEL[SYNC_SOURCE_OF_PROVIDER[read.provider]] : '';
  if (read.status === CHECK_READ_STATUS.read) {
    const stored = storedLines(check);
    const notGiven = stored.length > 0 ? ['The versions checked that this read did not give:', ...stored] : [];
    return [`${read.file} from ${host} repository ${read.repository}${read.branch ? `, branch ${read.branch}` : ''}`, ...githubDeployLines(check), ...deployLines(check), ...notGiven];
  }
  if (read.status === CHECK_READ_STATUS.failed) {
    const lastGood = read.lastGoodReadAt ? `The last good read was on ${formatDate(read.lastGoodReadAt)}${read.file ? ` (${read.file})` : ''}.` : 'No read has worked yet.';
    return [`The read of ${host} repository ${read.repository} failed: ${read.error ?? 'no reason given'}`, `${lastGood} Checked the versions stored instead, which may be out of date:`, ...storedLines(check)];
  }
  return [notLinkedLine(codeUrl), ...storedLines(check)];
}

function whatChanged({changes}: DependencyCheck): string[] {
  return changes.length === 0 ? ['No package changes'] : capped(changes.map(changeLine));
}

const noticeName = (notice: {externalId: string | null; title: string}) => notice.externalId ?? notice.title;

function resolvedLines({resolved}: DependencyCheck): string[] {
  const byPackage = new Map<string, string[]>();
  for (const notice of resolved) {
    byPackage.set(notice.component, [...(byPackage.get(notice.component) ?? []), noticeName(notice)]);
  }
  return capped([...byPackage].map(([component, names]) => `${component}: ${names.join(', ')}`));
}

/**
 * What to do about one package still at risk, as the notice inbox says it: the register knows no fixed version, so upgrade past
 * its advisories, mark them Not affected ([129]) if the version is fixed outside the registry, or record why the risk is accepted.
 * [130] An indirect package is updated through the package that brings it in, as its notice says.
 */
function stillOpenLines({stillOpen}: DependencyCheck): string[] {
  return capped(
    stillOpen.map(({name, currentVersion, isIndirect, sourceHost, notices}) => {
      const names = notices.map(noticeName).join(', ');
      const each = notices.length === 1 ? 'it' : 'each';
      const line = isIndirect
        ? `${name} ${currentVersion} (indirect): ${names}. Update the package that brings it in to a version that brings in a fixed one, mark ${each} Not affected, or record why the risk is accepted.`
        : `${name} ${currentVersion}: ${names}. Upgrade to a version without ${itOrThem(notices.length)}, mark ${each} Not affected if your version is fixed outside the registry, or record why the risk is accepted.`;
      // [157] A package from outside the npm registry says why the advisory database cannot tell.
      const offRegistry = offRegistryLine(sourceHost);
      return offRegistry ? `${line} ${offRegistry}` : line;
    }),
  );
}

const NOTICES_NOT_KNOWN: Record<CheckNoticesStatus, string[]> = {
  [CHECK_NOTICES.updated]: [],
  [CHECK_NOTICES.failed]: ['The notices could not be updated, so this result is incomplete: what was resolved and what is still open may be out of date.'],
  [CHECK_NOTICES.notChecked]: ['The notices were not checked: Check now ran out of time before the check, so what was resolved and what is still open may be out of date.'],
};

/** What this check could not find out; empty when its answer is complete. */
function notKnownLines({refresh, notChecked, indirectNotKnown, notices}: DependencyCheck): string[] {
  return [
    ...(refresh.notFound > 0 ? [`${plural(refresh.notFound, 'package')} not on the public npm registry, so OSV was not asked about ${itOrThem(refresh.notFound)}: advisories are not known.`] : []),
    ...(refresh.invalidVersion > 0 ? [`${plural(refresh.invalidVersion, 'package')} with a version that is not exact, so OSV cannot be asked about ${itOrThem(refresh.invalidVersion)}: import package-lock.json for exact versions.`] : []),
    ...(refresh.unavailable > 0 ? [`${plural(refresh.unavailable, 'package')} could not be checked: a source did not answer in time. Their last reading is kept.`] : []),
    ...(notChecked > 0 ? [`${plural(notChecked, 'package')} not checked: Check now ran out of time, or the version changed while it checked. Check now again to check them.`] : []),
    ...(indirectNotKnown > 0 ? [`${plural(indirectNotKnown, 'indirect package')} with advisories not known: this check got no answer from OSV for ${itOrThem(indirectNotKnown)} (it ran out of time, or OSV did not answer). Check now again to check ${itOrThem(indirectNotKnown)}.`] : []),
    ...NOTICES_NOT_KNOWN[notices],
  ];
}

function titleOf(check: DependencyCheck, open: number, isComplete: boolean): string {
  if (check.read.status === CHECK_READ_STATUS.failed) {
    return 'Checked, but the repository could not be read';
  }
  const checked = check.read.status === CHECK_READ_STATUS.read ? 'Checked' : 'Checked the versions stored';
  return open > 0 ? `${checked}: ${plural(open, 'package')} still at risk` : isComplete ? `${checked}: nothing to do` : `${checked}, but the result is incomplete`;
}

/**
 * "Nothing to do" only when nothing is open and the answer is complete: the read worked or no repository is linked (and
 * the first section says so), OSV answered for every package's current version and [130] every indirect package, and the
 * notices were updated. Otherwise it says what is not known. [143] `codeUrl` is the application's Code link, which says
 * why no repository was read.
 */
export function checkResultView(check: DependencyCheck, codeUrl: string | null = null): CheckResultView {
  const open = check.stillOpen.length;
  const notKnown = notKnownLines(check);
  const isComplete = check.read.status !== CHECK_READ_STATUS.failed && notKnown.length === 0;
  const sections: CheckSection[] = [
    {heading: 'What was read', lines: whatWasRead(check, codeUrl)},
    {heading: 'What changed', lines: whatChanged(check)},
    {heading: 'Resolved', lines: check.resolved.length > 0 ? resolvedLines(check) : ['No notice closed this time']},
    open > 0
      ? {heading: 'Still open', lines: stillOpenLines(check)}
      : isComplete
        ? {heading: 'Nothing to do', lines: ['No package has an open notice.']}
        : {heading: 'Still open', lines: ['No open notice found, but this result is incomplete.']},
    ...(notKnown.length > 0 ? [{heading: 'Not known', lines: notKnown}] : []),
  ];
  return {
    status: check.read.status === CHECK_READ_STATUS.read && isComplete && open === 0 ? CHECK_TONE.clear : CHECK_TONE.attention,
    title: titleOf(check, open, isComplete),
    sections,
    isOfferingSources: check.read.status === CHECK_READ_STATUS.notLinked,
  };
}
