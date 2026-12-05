import {MEMBER_ROLE} from '@/lib/constants';
import {apiClient} from '@/lib/ui/api-client';
import {ownerOptions} from '../../applications/people-options';
import {ReviewView} from './ReviewView';

/** [84] The bulk review (mockup 2): everything the sources found, ticked to add, and one Add. */
export default async function ReviewPage() {
  const client = apiClient();
  const [{user}, discovery, people] = await Promise.all([client.currentSession(), client.getDiscovery(), client.listPeople()]);
  return (
    <ReviewView
      discovery={discovery}
      people={ownerOptions(people)}
      isAdmin={user?.role === MEMBER_ROLE.admin}
      addKey={crypto.randomUUID()}
      now={new Date().toISOString()}
    />
  );
}
