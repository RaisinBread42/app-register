import {ENTITY_ACTION, MEMBER_ROLE, mayOnEntity} from '@/lib/constants';
import {apiClient, type PersonRef, type Risk} from '@/lib/ui/api-client';
import {leftContactLabel} from '@/lib/ui/cima';
import {keysFor} from '../../../../_components/idempotency-keys';
import {loadEntity} from '../load-entity';
import {RisksView} from './RisksView';

/** The people an owner can be: everyone active, then the risks' owners who have since left, marked so they can be kept. */
function ownerChoices(active: PersonRef[], risks: Risk[]): PersonRef[] {
  const isActive = new Set(active.map((person) => person.id));
  const left = new Map(risks.flatMap(({owner}) => (owner && !isActive.has(owner.id) ? [[owner.id, owner.name]] : [])));
  return [...active.map(({id, name}) => ({id, name})), ...[...left].map(([id, name]) => ({id, name: leftContactLabel(name)}))];
}

/**
 * [99] A legal entity's Risks tab: its risk register, escalated risks first, and its risk tolerance and reassessment
 * policy. Recording needs the record action; approving needs a signed-in person with the approve action, who did not
 * assess the risk; the policy needs the manage action. Owners come from People, by name only.
 */
export default async function CimaRisksPage({params}: {params: Promise<{entityId: string}>}) {
  const {entityId} = await params;
  const entity = await loadEntity(entityId);
  const client = apiClient();
  const [register, {user}] = await Promise.all([client.getRiskRegister(entityId), client.currentSession()]);
  const isAdmin = user?.role === MEMBER_ROLE.admin;
  const isOpen = !entity.archivedAt && user !== null;
  const mayRecord = isOpen && mayOnEntity(ENTITY_ACTION.record, entity.myRole, isAdmin);
  const mayApprove = isOpen && mayOnEntity(ENTITY_ACTION.approve, entity.myRole, isAdmin);
  const mayManage = isOpen && mayOnEntity(ENTITY_ACTION.manage, entity.myRole, isAdmin);
  const people = mayRecord ? ownerChoices(await client.listPeople(), register.risks) : [];
  return (
    <RisksView
      entity={entity}
      register={register}
      mayRecord={mayRecord}
      mayApprove={mayApprove}
      mayManage={mayManage}
      userId={user?.id ?? null}
      people={people}
      keys={{add: crypto.randomUUID(), policy: crypto.randomUUID(), change: keysFor(register.risks), approve: keysFor(register.risks)}}
    />
  );
}
