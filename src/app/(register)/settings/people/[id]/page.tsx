import {notFound} from 'next/navigation';
import {HAND_OVER_ITEM, HTTP_STATUS} from '@/lib/constants';
import {ApiError, apiClient, type Footprint} from '@/lib/ui/api-client';
import {keysFor} from '../../../_components/idempotency-keys';
import {PersonView} from './PersonView';
import {handOverKey} from '@/lib/ui/hand-over-keys';

type Props = {params: Promise<{id: string}>};

/** The person, or the 404 page when the API does not know them (another workspace's id too). */
async function loadFootprint(id: string): Promise<Footprint> {
  try {
    return await apiClient().getFootprint(id);
  } catch (error) {
    if (error instanceof ApiError && error.status === HTTP_STATUS.notFound) {
      notFound();
    }
    throw error;
  }
}

/** [79] A person's page: what they own, back up and have access to, their notices, and the leaver checklist. */
export default async function PersonPage({params}: Props) {
  const {id} = await params;
  const [footprint, people] = await Promise.all([loadFootprint(id), apiClient().listPeople()]);
  const items = [
    ...footprint.owns.map((app) => handOverKey(HAND_OVER_ITEM.owner, app.id)),
    ...footprint.backs.map((app) => handOverKey(HAND_OVER_ITEM.backupOwner, app.id)),
    ...footprint.notices.map((notice) => handOverKey(HAND_OVER_ITEM.notice, notice.matchId)),
  ];
  return (
    <PersonView
      footprint={footprint}
      recipients={people.filter((person) => person.id !== id).map((person) => ({id: person.id, name: person.name}))}
      keys={{markLeft: crypto.randomUUID(), handOverAll: crypto.randomUUID(), handOver: keysFor(items.map((key) => ({id: key}))), markRemoved: keysFor(footprint.access)}}
    />
  );
}
