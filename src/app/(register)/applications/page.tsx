import {PLAN_ALLOWANCE, UI_QUERY, UI_QUERY_ON} from '@/lib/constants';
import {todayIso} from '@/lib/notice-alerts';
import {apiClient} from '@/lib/ui/api-client';
import {checkedPhrase, topIssues} from '@/lib/ui/catalog';
import {fullAllowance} from '@/lib/ui/plan-limits';
import {appListViewFrom, textParam, type SearchParams} from '@/lib/ui/list-filters';
import {keysFor} from '../_components/idempotency-keys';
import {ownerOptions} from './people-options';
import {ApplicationsView} from './ApplicationsView';

export default async function ApplicationsPage({searchParams}: {searchParams: Promise<SearchParams>}) {
  const params = await searchParams;
  const client = apiClient();
  // Notices only feed the issue column, sources only the header's "checked 4 min ago": if either fails, the list
  // still shows and says so.
  // [83] The plan only decides whether the upgrade card shows: if it cannot be read, the list shows without it.
  const [apps, archivedApps, people, notices, sources, onboarding, plan] = await Promise.all([
    client.listApps(),
    client.listArchivedApps(),
    client.listPeople(),
    client.listNotices().catch(() => null),
    client.listMonitoringSources().catch(() => null),
    client.getOnboarding().catch(() => null),
    client.getPlan().catch(() => null),
  ]);
  return (
    <ApplicationsView
      apps={apps}
      archivedApps={archivedApps}
      unarchiveKeys={keysFor(archivedApps)}
      issues={notices ? Object.fromEntries(topIssues(notices)) : null}
      people={ownerOptions(people)}
      addKey={crypto.randomUUID()}
      importKey={crypto.randomUUID()}
      hasDemoData={Boolean(onboarding?.demoLoadedAt)}
      fullApps={fullAllowance(plan, PLAN_ALLOWANCE.apps)}
      initialView={appListViewFrom(params)}
      isAddOpen={textParam(params, UI_QUERY.add) === UI_QUERY_ON}
      today={todayIso()}
      checked={checkedPhrase(sources, new Date())}
    />
  );
}
