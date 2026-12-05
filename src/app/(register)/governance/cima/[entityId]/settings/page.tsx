import {ENTITY_ACTION, MEMBER_ROLE, mayOnEntity} from '@/lib/constants';
import {apiClient, type PersonRef} from '@/lib/ui/api-client';
import {keysFor} from '../../../../_components/idempotency-keys';
import {loadEntity} from '../load-entity';
import {EntitySettingsView} from './EntitySettingsView';

const nameOnly = ({id, name}: PersonRef): PersonRef => ({id, name});

/**
 * [93] A legal entity's Settings tab: its profile (changed by its compliance owner or an Admin) and who holds which
 * role (given and removed by an Admin, the tenant admin). Only names reach the browser, never email addresses.
 */
export default async function CimaEntitySettingsPage({params}: {params: Promise<{entityId: string}>}) {
  const {entityId} = await params;
  const entity = await loadEntity(entityId);
  const client = apiClient();
  const [roles, {user}] = await Promise.all([client.listEntityRoles(entityId), client.currentSession()]);
  const isAdmin = user?.role === MEMBER_ROLE.admin;
  const mayChange = mayOnEntity(ENTITY_ACTION.manage, entity.myRole, isAdmin);
  const [people, members] = await Promise.all([mayChange ? client.listPeople() : [], isAdmin ? client.listUsers() : []]);
  return (
    <EntitySettingsView
      entity={entity}
      roles={roles}
      isAdmin={isAdmin}
      mayChange={mayChange}
      people={people.map(nameOnly)}
      members={members.map(nameOnly)}
      keys={{profile: crypto.randomUUID(), archive: crypto.randomUUID(), grant: crypto.randomUUID(), remove: keysFor(roles)}}
    />
  );
}
