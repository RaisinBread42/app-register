import {MEMBER_ROLE} from '@/lib/constants';
import {apiClient, type PersonRef} from '@/lib/ui/api-client';
import {CimaEntitiesView} from './CimaEntitiesView';

const nameOnly = ({id, name}: PersonRef): PersonRef => ({id, name});

/**
 * Governance › CIMA ([93]): the legal entities the signed-in person can see (every one for an Admin, who is tenant
 * admin of each), and for an Admin the form to add one. Only names reach the browser, never email addresses.
 */
export default async function CimaPage() {
  const client = apiClient();
  const [{user}, entities] = await Promise.all([client.currentSession(), client.listLegalEntities()]);
  const isAdmin = user?.role === MEMBER_ROLE.admin;
  const [people, members] = isAdmin ? await Promise.all([client.listPeople(), client.listUsers()]) : [[], []];
  return <CimaEntitiesView entities={entities} isAdmin={isAdmin} people={people.map(nameOnly)} members={members.map(nameOnly)} addKey={crypto.randomUUID()} />;
}
