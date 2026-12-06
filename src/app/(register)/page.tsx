import {OVERVIEW_ACTIVITY_LIMIT} from '@/lib/constants';
import {todayIso} from '@/lib/notice-alerts';
import {apiClient} from '@/lib/ui/api-client';
import {ownerOptions} from './applications/people-options';
import {OverviewView} from './OverviewView';

/**
 * Overview loads summaries only (no per-app detail): apps, open notices, sources and
 * recent activity, [38] the first-run checklist and [85] what is new this week. Sources, activity, the checklist and the
 * changes are secondary: if one
 * fails, the rest still shows.
 */
export default async function OverviewPage() {
  const client = apiClient();
  const [apps, people, notices, sources, activity, onboarding, changes] = await Promise.all([
    client.listApps(),
    client.listPeople(),
    client.listNotices(),
    client.listMonitoringSources().catch(() => null),
    client.listAuditEvents({limit: OVERVIEW_ACTIVITY_LIMIT}).catch(() => null),
    client.getOnboarding().catch(() => null),
    client.listChanges().catch(() => null),
  ]);
  return (
    <OverviewView
      apps={apps}
      notices={notices}
      sources={sources}
      activity={activity}
      people={ownerOptions(people)}
      addKey={crypto.randomUUID()}
      onboarding={onboarding}
      changes={changes && {proposals: changes.proposals.length, facts: changes.factCount + changes.resolved.length}}
      importKey={crypto.randomUUID()}
      today={todayIso()}
      now={new Date().toISOString()}
    />
  );
}
