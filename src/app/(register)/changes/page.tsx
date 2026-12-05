import {PROPOSAL_KIND, UI_QUERY, UI_QUERY_ON} from '@/lib/constants';
import {apiClient} from '@/lib/ui/api-client';
import {keysFor} from '../_components/idempotency-keys';
import {ownerOptions} from '../applications/people-options';
import {ChangesView} from './ChangesView';

/** [85] New this week (mockup 3): what the sync engine needs a person to decide, then what it recorded and closed for them. */
export default async function ChangesPage({searchParams}: {searchParams: Promise<Record<string, string | undefined>>}) {
  const changes = await apiClient().listChanges();
  const isAll = (await searchParams)[UI_QUERY.all] === UI_QUERY_ON;
  // [87] Accepting a new SaaS app asks who owns it, so People is read only when one waits.
  const hasNewApps = changes.proposals.some((proposal) => proposal.kind === PROPOSAL_KIND.saasApp);
  const people = hasNewApps ? ownerOptions(await apiClient().listPeople()) : [];
  return (
    <ChangesView
      changes={changes}
      isAll={isAll}
      people={people}
      now={new Date().toISOString()}
      keys={{accept: keysFor(changes.proposals), ignore: keysFor(changes.proposals)}}
    />
  );
}
