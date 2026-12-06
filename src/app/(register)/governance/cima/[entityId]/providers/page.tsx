import {ENTITY_ACTION, MEMBER_ROLE, mayOnEntity} from '@/lib/constants';
import {apiClient} from '@/lib/ui/api-client';
import {loadEntity} from '../load-entity';
import {ProvidersView} from './ProvidersView';

/**
 * [97] A legal entity's Providers tab: its outsourcing register, the concentration view and the register's suppliers
 * and hosting providers to link. Only names reach the browser, never email addresses.
 */
export default async function CimaProvidersPage({params}: {params: Promise<{entityId: string}>}) {
  const {entityId} = await params;
  const entity = await loadEntity(entityId);
  const client = apiClient();
  const [register, {user}] = await Promise.all([client.getProviderRegister(entityId), client.currentSession()]);
  const mayRecord = !entity.archivedAt && mayOnEntity(ENTITY_ACTION.record, entity.myRole, user?.role === MEMBER_ROLE.admin);
  const apps = mayRecord ? (await client.listApps()).map(({id, name}) => ({id, name})) : [];
  return (
    <ProvidersView
      entity={entity}
      register={register}
      mayRecord={mayRecord}
      apps={apps}
      keys={{add: crypto.randomUUID(), suggestions: Object.fromEntries(register.suggestions.map((suggestion) => [suggestion.name, crypto.randomUUID()]))}}
    />
  );
}
