import {todayIso} from '@/lib/notice-alerts';
import {apiClient} from '@/lib/ui/api-client';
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
      activeApps={apps.map(({id, name, repositoryUrl}) => ({id, name, repositoryUrl}))}
      addKey={crypto.randomUUID()}
      linkKey={crypto.randomUUID()}
    />
  );
}
