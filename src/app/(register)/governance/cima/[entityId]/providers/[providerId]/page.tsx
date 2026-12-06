import {notFound} from 'next/navigation';
import {DUE_DILIGENCE_AREAS, ENTITY_ACTION, HTTP_STATUS, MEMBER_ROLE, mayOnEntity} from '@/lib/constants';
import {ApiError, apiClient, type Arrangement, type CimaProviderDetail, type PersonRef} from '@/lib/ui/api-client';
import {leftContactLabel} from '@/lib/ui/cima';
import {keysFor} from '../../../../../_components/idempotency-keys';
import {loadEntity} from '../../load-entity';
import {ProviderView} from './ProviderView';

/** The people an owner can be: everyone active, then the provider's owners who have since left, marked so they can be kept. */
function ownerChoices(active: PersonRef[], provider: CimaProviderDetail): PersonRef[] {
  const isActive = new Set(active.map((person) => person.id));
  const left = new Map(provider.arrangements.flatMap(({owner}) => (owner && !isActive.has(owner.id) ? [[owner.id, owner.name]] : [])));
  return [...active.map(({id, name}) => ({id, name})), ...[...left].map(([id, name]) => ({id, name: leftContactLabel(name)}))];
}

/** [99] One fresh key per due diligence action on an arrangement: each area, the review, an exception and each approval. */
function dueDiligenceKeys(arrangement: Arrangement) {
  return {
    record: Object.fromEntries(DUE_DILIGENCE_AREAS.map((area) => [area, crypto.randomUUID()])),
    review: crypto.randomUUID(),
    exception: crypto.randomUUID(),
    approve: keysFor(arrangement.dueDiligenceExceptions),
  };
}

/** [97] One provider of a legal entity: its details, linked apps, arrangements and history. Another entity's provider is the 404 page. */
export default async function CimaProviderPage({params}: {params: Promise<{entityId: string; providerId: string}>}) {
  const {entityId, providerId} = await params;
  const entity = await loadEntity(entityId);
  const client = apiClient();
  let provider: CimaProviderDetail;
  try {
    provider = await client.getProvider(entityId, providerId);
  } catch (error) {
    if (error instanceof ApiError && error.status === HTTP_STATUS.notFound) {
      notFound();
    }
    throw error;
  }
  const {user} = await client.currentSession();
  const mayRecord = !entity.archivedAt && mayOnEntity(ENTITY_ACTION.record, entity.myRole, user?.role === MEMBER_ROLE.admin);
  const mayApprove = !entity.archivedAt && user !== null && mayOnEntity(ENTITY_ACTION.approve, entity.myRole, user.role === MEMBER_ROLE.admin);
  const [people, apps] = mayRecord ? await Promise.all([client.listPeople(), client.listApps()]) : [[], []];
  return (
    <ProviderView
      entity={entity}
      provider={provider}
      mayRecord={mayRecord}
      mayApprove={mayApprove}
      userId={user?.id ?? null}
      people={mayRecord ? ownerChoices(people, provider) : []}
      apps={apps.map(({id, name}) => ({id, name}))}
      keys={{
        provider: crypto.randomUUID(),
        arrangement: crypto.randomUUID(),
        link: crypto.randomUUID(),
        change: keysFor(provider.arrangements),
        terminate: keysFor(provider.arrangements),
        dueDiligence: Object.fromEntries(provider.arrangements.map((arrangement) => [arrangement.id, dueDiligenceKeys(arrangement)])),
      }}
    />
  );
}
