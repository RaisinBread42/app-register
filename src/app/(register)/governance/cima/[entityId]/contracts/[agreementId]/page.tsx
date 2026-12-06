import {notFound} from 'next/navigation';
import {ARRANGEMENT_STATUS, ENTITY_ACTION, HTTP_STATUS, MEMBER_ROLE, PERSON_STATUS, mayOnEntity} from '@/lib/constants';
import {ApiError, apiClient, type CimaAgreementDetail, type PersonRef} from '@/lib/ui/api-client';
import {leftContactLabel} from '@/lib/ui/cima';
import {keysFor} from '../../../../../_components/idempotency-keys';
import {loadEntity} from '../../load-entity';
import {AgreementView} from './AgreementView';

/** The people an owner can be: everyone active, then the agreement's owners who have since left, marked so they can be kept. */
function ownerChoices(active: PersonRef[], agreement: CimaAgreementDetail): PersonRef[] {
  const isActive = new Set(active.map((person) => person.id));
  const owners = [agreement.owner, ...agreement.obligations.map((obligation) => obligation.owner)];
  const left = new Map(owners.flatMap((owner) => (owner && !isActive.has(owner.id) ? [[owner.id, owner.name]] : [])));
  return [...active, ...[...left].map(([id, name]) => ({id, name: leftContactLabel(name)}))];
}

/** [98] One agreement of a legal entity: its notice deadline, clause checklist, obligations, versions and history. Another entity's agreement is the 404 page. */
export default async function CimaAgreementPage({params}: {params: Promise<{entityId: string; agreementId: string}>}) {
  const {entityId, agreementId} = await params;
  const entity = await loadEntity(entityId);
  const client = apiClient();
  let agreement: CimaAgreementDetail;
  try {
    agreement = await client.getAgreement(entityId, agreementId);
  } catch (error) {
    if (error instanceof ApiError && error.status === HTTP_STATUS.notFound) {
      notFound();
    }
    throw error;
  }
  const {user} = await client.currentSession();
  const isAdmin = user?.role === MEMBER_ROLE.admin;
  const mayRecord = !entity.archivedAt && mayOnEntity(ENTITY_ACTION.record, entity.myRole, isAdmin);
  const mayApprove = !entity.archivedAt && mayOnEntity(ENTITY_ACTION.approve, entity.myRole, isAdmin);
  const [people, providers] = mayRecord ? await Promise.all([client.listPeople(), client.getProviderRegister(entityId)]) : [[], null];
  const active = people.filter((person) => person.status === PERSON_STATUS.active).map(({id, name}) => ({id, name}));
  const provider = providers?.providers.find((item) => item.id === agreement.providerId);
  const clauses = agreement.current.clauses;
  return (
    <AgreementView
      entity={entity}
      agreement={agreement}
      mayRecord={mayRecord}
      mayApprove={mayApprove}
      myUserId={user?.id ?? null}
      people={mayRecord ? ownerChoices(active, agreement) : []}
      arrangements={(provider?.arrangements ?? []).filter((arrangement) => arrangement.status !== ARRANGEMENT_STATUS.terminated).map(({id, service}) => ({id, name: service}))}
      keys={{
        agreement: crypto.randomUUID(),
        version: crypto.randomUUID(),
        obligation: crypto.randomUUID(),
        record: keysFor(clauses),
        approve: keysFor(clauses),
        change: keysFor(agreement.obligations),
        met: keysFor(agreement.obligations),
      }}
    />
  );
}
