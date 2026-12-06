import {PACK_STATUS} from '@/lib/constants';
import {apiClient} from '@/lib/ui/api-client';
import {EntityOverview} from './EntityOverview';
import {loadEntity} from './load-entity';

/**
 * [93] A legal entity's Overview tab: what is missing from its profile first; [94] then its readiness and control gaps.
 * [100] An overdue or to-notify-now incident comes before everything, and overrides any positive summary.
 * [101] Then overdue actions and missing evidence, what is coming up and the latest approved assessment.
 */
export default async function CimaEntityOverviewPage({params}: {params: Promise<{entityId: string}>}) {
  const {entityId} = await params;
  const [entity, controls, incidents, register] = await Promise.all([loadEntity(entityId), apiClient().listEntityControls(entityId), apiClient().listCimaIncidents(entityId), apiClient().getAssessmentRegister(entityId)]);
  return (
    <EntityOverview
      entity={entity}
      readiness={controls.readiness}
      hasActivePack={controls.packs.some((pack) => pack.status === PACK_STATUS.active && !controls.available.some((available) => available.key === pack.packKey && available.isExcluded))}
      incidents={incidents}
      register={register}
      now={new Date().toISOString()}
    />
  );
}
