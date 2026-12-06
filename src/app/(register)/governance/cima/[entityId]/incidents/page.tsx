import {ENTITY_ACTION, MEMBER_ROLE, mayOnEntity} from '@/lib/constants';
import {apiClient} from '@/lib/ui/api-client';
import {loadEntity} from '../load-entity';
import {IncidentsView} from './IncidentsView';

/**
 * [100] A legal entity's Incidents tab: the incidents most urgent on the notification clock first, and recording one
 * for those who may (its compliance owner, a contributor, or an Admin as tenant admin). Owners come from People, by name only.
 */
export default async function CimaIncidentsPage({params}: {params: Promise<{entityId: string}>}) {
  const {entityId} = await params;
  const entity = await loadEntity(entityId);
  const client = apiClient();
  const [incidents, {user}] = await Promise.all([client.listCimaIncidents(entityId), client.currentSession()]);
  const mayRecord = !entity.archivedAt && mayOnEntity(ENTITY_ACTION.record, entity.myRole, user?.role === MEMBER_ROLE.admin);
  const people = mayRecord ? (await client.listPeople()).map(({id, name}) => ({id, name})) : [];
  return <IncidentsView entity={entity} incidents={incidents} mayRecord={mayRecord} people={people} now={new Date().toISOString()} recordKey={crypto.randomUUID()} />;
}
