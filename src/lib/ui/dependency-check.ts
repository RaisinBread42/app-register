import {CHANGE_KIND, CHECK_READ_STATUS, STORED_VERSIONS_ORIGIN, SYNC_SOURCE_LABEL, SYNC_SOURCE_OF_PROVIDER, type StoredVersionsOrigin} from '@/lib/constants';
import type {DependencyCheck} from './api-client';
import {formatDate} from './register-view';

/**
 * [131] What the Dependencies tab says after Check now, from that request's own answer: what was read, what changed,
 * what it resolved and what is still open, or that there is nothing to do. Display only; the API worked it out.
 */

export type CheckSection = {heading: string; lines: string[]};

/** The banner's colour: green only when a package file was read, every package was checked and nothing is open. */
const CHECK_TONE = {clear: 'success', attention: 'warning'} as const;

export type CheckResultView = {
  status: (typeof CHECK_TONE)[keyof typeof CHECK_TONE];
  title: string;
  sections: CheckSection[];
  /** No repository linked: offer the actions that bring current versions (Link a repository, Import package file). */
  isOfferingSources: boolean;
};

/** How many lines one section lists before "and N more". */
export const CHECK_LINES_SHOWN = 8;

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

const STORED_ORIGIN_LABEL: Record<StoredVersionsOrigin, (packages: number) => string> = {
  [STORED_VERSIONS_ORIGIN.deployReport]: (packages) => `${plural(packages, 'package')} from deploy reports`,
  [STORED_VERSIONS_ORIGIN.import]: (packages) => `${plural(packages, 'package')} imported from a package file or an earlier repository read`,
  [STORED_VERSIONS_ORIGIN.manual]: (packages) => `${plural(packages, 'package')} entered by hand`,
};

const STORED_ORIGIN_WHEN: Record<StoredVersionsOrigin, string> = {
  [STORED_VERSIONS_ORIGIN.deployReport]: 'latest report',
  [STORED_VERSIONS_ORIGIN.import]: 'newest added',
  [STORED_VERSIONS_ORIGIN.manual]: 'newest added',
};

function capped(lines: string[]): string[] {
  return lines.length > CHECK_LINES_SHOWN ? [...lines.slice(0, CHECK_LINES_SHOWN), `and ${lines.length - CHECK_LINES_SHOWN} more`] : lines;
}

function whatWasRead({read, storedVersions}: DependencyCheck): string[] {
  const host = read.provider ? SYNC_SOURCE_LABEL[SYNC_SOURCE_OF_PROVIDER[read.provider]] : '';
  const stored = storedVersions.map(({origin, packages, at}) => `${STORED_ORIGIN_LABEL[origin](packages)}${at ? ` (${STORED_ORIGIN_WHEN[origin]} ${formatDate(at)})` : ''}`);
  if (read.status === CHECK_READ_STATUS.read) {
    return [`${read.file} from ${host} repository ${read.repository}${read.branch ? `, branch ${read.branch}` : ''}`];
  }
  if (read.status === CHECK_READ_STATUS.failed) {
    const lastGood = read.lastGoodReadAt
      ? `Checked the versions of the last good read instead, on ${formatDate(read.lastGoodReadAt)}${read.file ? ` (${read.file})` : ''}: they may be out of date.`
      : 'No read has worked yet: checked the versions stored, which may be out of date.';
    return [`The read of ${host} repository ${read.repository} failed: ${read.error ?? 'no reason given'}`, lastGood, ...(read.lastGoodReadAt ? [] : stored)];
  }
  return ['No repository is linked: checked the versions stored, which may be out of date.', ...stored];
}

function whatChanged({changes}: DependencyCheck): string[] {
  if (changes.length === 0) {
    return ['No package changes'];
  }
  return capped(
    changes.map((change) =>
      change.kind === CHANGE_KIND.packageAdded ? `${change.name} ${change.to} added` : change.kind === CHANGE_KIND.packageRemoved ? `${change.name} ${change.from} removed` : `${change.name} ${change.from} → ${change.to}`,
    ),
  );
}

const noticeName = (notice: {externalId: string | null; title: string}) => notice.externalId ?? notice.title;

function resolvedLines({resolved}: DependencyCheck): string[] {
  const byPackage = new Map<string, string[]>();
  for (const notice of resolved) {
    byPackage.set(notice.component, [...(byPackage.get(notice.component) ?? []), noticeName(notice)]);
  }
  return capped([...byPackage].map(([component, names]) => `${component}: ${names.join(', ')}`));
}

/** What to do about one package still at risk: the register knows no fixed version, so upgrade past its advisories or record why they do not apply. */
function stillOpenLines({stillOpen}: DependencyCheck): string[] {
  return capped(
    stillOpen.map(({name, currentVersion, notices}) => {
      const names = notices.map(noticeName).join(', ');
      return `${name} ${currentVersion}: ${names}. Upgrade to a version without ${notices.length === 1 ? 'it' : 'them'}, or record why ${notices.length === 1 ? 'it does' : 'they do'} not apply.`;
    }),
  );
}

function checkNote({refresh}: DependencyCheck): string[] {
  return refresh.unavailable > 0 ? [`${plural(refresh.unavailable, 'package')} could not be checked: a source did not answer in time. Their last reading is kept.`] : [];
}

export function checkResultView(check: DependencyCheck): CheckResultView {
  const isRead = check.read.status === CHECK_READ_STATUS.read;
  const open = check.stillOpen.length;
  const title = !isRead
    ? check.read.status === CHECK_READ_STATUS.failed
      ? 'Checked, but the repository could not be read'
      : 'Checked the versions stored'
    : open > 0
      ? `Checked: ${plural(open, 'package')} still at risk`
      : 'Checked: nothing to do';
  const sections: CheckSection[] = [
    {heading: 'What was read', lines: [...whatWasRead(check), ...checkNote(check)]},
    {heading: 'What changed', lines: whatChanged(check)},
    {heading: 'Resolved', lines: check.resolved.length > 0 ? resolvedLines(check) : ['No notice closed this time']},
    open > 0 ? {heading: 'Still open', lines: stillOpenLines(check)} : {heading: 'Nothing to do', lines: ['No package has an open notice.']},
  ];
  return {
    status: isRead && open === 0 && check.refresh.unavailable === 0 ? CHECK_TONE.clear : CHECK_TONE.attention,
    title,
    sections,
    isOfferingSources: check.read.status === CHECK_READ_STATUS.notLinked,
  };
}
