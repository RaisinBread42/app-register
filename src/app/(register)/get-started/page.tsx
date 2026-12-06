import {MEMBER_ROLE} from '@/lib/constants';
import {apiClient} from '@/lib/ui/api-client';
import {GetStartedView} from './GetStartedView';

/** [84] "Where are your apps?" (mockup 1): first run, and later from Applications. */
export default async function GetStartedPage() {
  const client = apiClient();
  const [{user}, discovery] = await Promise.all([client.currentSession(), client.getDiscovery()]);
  return <GetStartedView sources={discovery.sources} isAdmin={user?.role === MEMBER_ROLE.admin} importKey={crypto.randomUUID()} />;
}
