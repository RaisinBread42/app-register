import {ARRANGEMENT_STATUS, ENTITY_ACTION, MEMBER_ROLE, PERSON_STATUS, mayOnEntity} from '@/lib/constants';
import {apiClient} from '@/lib/ui/api-client';
import {loadEntity} from '../load-entity';
import {ContractsView} from './ContractsView';

/**
 * [98] A legal entity's Contracts tab: its agreements with its [97] providers, soonest notice deadline first, with what
 * each is missing, and the entity's reminder offsets. Owners come from People, by name only.
 */
export default async function CimaContractsPage({params}: {params: Promise<{entityId: string}>}) {
  const {entityId} = await params;
  const entity = await loadEntity(entityId);
  const client = apiClient();
  const [register, {user}] = await Promise.all([client.getContractRegister(entityId), client.currentSession()]);
  const isAdmin = user?.role === MEMBER_ROLE.admin;
  const mayRecord = !entity.archivedAt && mayOnEntity(ENTITY_ACTION.record, entity.myRole, isAdmin);
  const mayManage = !entity.archivedAt && mayOnEntity(ENTITY_ACTION.manage, entity.myRole, isAdmin);
  const [providers, people] = mayRecord ? await Promise.all([client.getProviderRegister(entityId), client.listPeople()]) : [null, []];
  return (
    <ContractsView
      entity={entity}
      register={register}
      mayRecord={mayRecord}
      mayManage={mayManage}
      providers={(providers?.providers ?? []).map((provider) => ({
        id: provider.id,
        name: provider.legalName,
        arrangements: provider.arrangements.filter((arrangement) => arrangement.status !== ARRANGEMENT_STATUS.terminated).map(({id, service}) => ({id, name: service})),
      }))}
      people={people.filter((person) => person.status === PERSON_STATUS.active).map(({id, name}) => ({id, name}))}
      keys={{add: crypto.randomUUID(), reminders: crypto.randomUUID()}}
    />
  );
}
