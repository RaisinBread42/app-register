import {ENTITY_ACTION, MEMBER_ROLE, mayOnEntity} from '@/lib/constants';
import {todayIn} from '@/lib/contract-dates';
import {apiClient, type ContinuityPlan} from '@/lib/ui/api-client';
import type {PlanKeys} from '@/lib/ui/cima-continuity';
import {keysFor} from '../../../../_components/idempotency-keys';
import {loadEntity} from '../load-entity';
import {ContinuityView} from './ContinuityView';

function planKeys(plan: ContinuityPlan): PlanKeys {
  return {edit: crypto.randomUUID(), schedule: crypto.randomUUID(), providers: Object.fromEntries(plan.providers.map((provider) => [provider.providerId, crypto.randomUUID()]))};
}

/**
 * [104] A legal entity's Continuity tab: what no plan covers and the plans with gaps first, then each plan's apps,
 * providers and recovery exercises, and the exit tasks of its arrangements. Owners are the entity's role holders, by
 * name only; evidence comes from its vault. An archived entity is read only.
 */
export default async function CimaContinuityPage({params}: {params: Promise<{entityId: string}>}) {
  const {entityId} = await params;
  const entity = await loadEntity(entityId);
  const client = apiClient();
  const [register, {user}] = await Promise.all([client.getContinuityRegister(entityId), client.currentSession()]);
  const mayRecord = !entity.archivedAt && mayOnEntity(ENTITY_ACTION.record, entity.myRole, user?.role === MEMBER_ROLE.admin);
  // Choices are only offered in the forms of those who may record.
  const [assets, providers, vault, roles] = mayRecord
    ? await Promise.all([client.listEntityAssets(entityId), client.getProviderRegister(entityId), client.listEvidence(entityId), client.listEntityRoles(entityId)])
    : [null, null, null, []];
  const plans = register.plans;
  return (
    <ContinuityView
      entity={entity}
      register={register}
      mayRecord={mayRecord}
      today={todayIn(entity.timeZone, new Date())}
      choices={{
        assets: (assets?.assets ?? []).filter((asset) => !asset.removedAt && !asset.app.archivedAt).map((asset) => ({value: asset.id, label: asset.app.name})),
        providers: (providers?.providers ?? []).map((provider) => ({value: provider.id, label: provider.legalName})),
        arrangements: (providers?.providers ?? []).flatMap((provider) => provider.arrangements.map((arrangement) => ({value: arrangement.id, label: `${provider.legalName} · ${arrangement.service}`}))),
        evidence: (vault?.evidence ?? []).filter((item) => !item.archivedAt).map((item) => ({value: item.id, label: item.title})),
        owners: [...new Map(roles.filter((role) => !role.removedAt).map((role) => [role.user.id, {value: role.user.id, label: role.user.name}])).values()],
      }}
      keys={{
        add: crypto.randomUUID(),
        addTask: crypto.randomUUID(),
        plans: Object.fromEntries(plans.map((plan) => [plan.id, planKeys(plan)])),
        exercises: keysFor(plans.flatMap((plan) => plan.exercises)),
        tasks: keysFor(register.exitTasks),
      }}
    />
  );
}
