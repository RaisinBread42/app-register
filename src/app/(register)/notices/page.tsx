import {OPEN_MATCH_STATUSES} from '@/lib/constants';
import {todayIso} from '@/lib/notice-alerts';
import {apiClient} from '@/lib/ui/api-client';
import {iconVersion} from '@/lib/ui/app-icon';
import {isCodeFixable} from '@/lib/ui/fix-instructions';
import {hasEverAnswered, staleSources} from '@/lib/ui/freshness';
import {checkedLine} from '@/lib/ui/notice-panel';
import {ownerOptions} from '../applications/people-options';
import {keysFor} from '../_components/idempotency-keys';
import {NoticesView} from './NoticesView';

/** The notice inbox (spec §4): open notices on active apps, with the source and the actions in context. */
export default async function NoticesPage() {
  const client = apiClient();
  const [notices, people, sources, apps] = await Promise.all([client.listNotices(), client.listPeople(), client.listMonitoringSources(), client.listApps()]);
  const matches = notices.flatMap((notice) => notice.matches);
  const now = new Date();
  // #119: the latest known version of each package, for the apps that have something to copy fix instructions for.
  const fixableAppIds = new Set(
    notices
      .filter(isCodeFixable)
      .flatMap((notice) => notice.matches)
      .filter((match) => OPEN_MATCH_STATUSES.includes(match.status))
      .map((match) => match.app.id),
  );
  const details = await Promise.all([...fixableAppIds].map((id) => client.getApp(id).catch(() => null)));
  // [129] With each package's id, version and advisories, for "Not affected…" on an advisory's notice.
  const packages = new Map(
    details.flatMap((detail) =>
      detail ? [[detail.id, detail.dependencies.map(({id, name, currentVersion, latestVersion, sourceHost, advisories}) => ({id, name, currentVersion, latestVersion, sourceHost, advisories}))] as const] : [],
    ),
  );
  return (
    <NoticesView
      notices={notices}
      people={ownerOptions(people)}
      keys={{status: keysFor(matches), assign: keysFor(matches), undo: keysFor(matches)}}
      staleSources={staleSources(sources, now).map((source) => source.name)}
      hasAnySourceAnswered={hasEverAnswered(sources)}
      checked={checkedLine(sources, now)}
      today={todayIso()}
      now={now.toISOString()}
      activeApps={apps.map((app) => ({id: app.id, name: app.name, repositoryUrl: app.repositoryUrl, iconVersion: iconVersion(app), packages: packages.get(app.id) ?? []}))}
      addKey={crypto.randomUUID()}
      linkKey={crypto.randomUUID()}
    />
  );
}
