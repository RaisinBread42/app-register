import {unstable_rethrow} from 'next/navigation';
import {todayIso} from '@/lib/notice-alerts';
import {apiClient} from '@/lib/ui/api-client';
import {GovernanceView} from './GovernanceView';

/** A list that could not be read is null; a redirect to sign in (an ended session) still goes through. */
function orNull(error: unknown): null {
  unstable_rethrow(error);
  console.error('Governance: a list could not be read', {name: (error as Error | undefined)?.name, status: (error as {status?: number} | undefined)?.status});
  return null;
}

/**
 * The Governance Board ([49]): a read-only summary over data the register already holds
 * (apps, notices, people, sources). Only active people's ids reach the browser: the board
 * needs to know who is still active, not anyone's email. [78] When apps, people or notices
 * cannot be read, the board says so instead of counting from part of the data.
 */
export default async function GovernancePage() {
  const client = apiClient();
  const [apps, people, notices, leavers, sources, onboarding] = await Promise.all([
    client.listApps().catch(orNull),
    client.listPeople().catch(orNull),
    client.listNotices().catch(orNull),
    client.listLeavers().catch(orNull),
    client.listMonitoringSources().catch(() => null),
    client.getOnboarding().catch(() => null),
  ]);
  return (
    <GovernanceView
      apps={apps}
      activePersonIds={people && people.map((person) => person.id)}
      notices={notices}
      leavers={leavers}
      sources={sources}
      today={todayIso()}
      now={new Date().toISOString()}
      hasDemoData={Boolean(onboarding?.demoLoadedAt)}
    />
  );
}
