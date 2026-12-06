import {PACK_STATUS} from '@/lib/constants';
import {apiClient} from '@/lib/ui/api-client';
import {EntityOverview} from './EntityOverview';
import {loadEntity} from './load-entity';

/**
 * [93] A legal entity's Overview tab: what is missing from its profile first; [94] then its readiness and control gaps.
 * [100] An overdue or to-notify-now incident comes before everything, and overrides any positive summary.
 */
export default async function CimaEntityOverviewPage({params}: {params: Promise<{entityId: string}>}) {
  const {entityId} = await params;
  const [entity, controls, incidents] = await Promise.all([loadEntity(entityId), apiClient().listEntityControls(entityId), apiClient().listCimaIncidents(entityId)]);
  return (
    <EntityOverview
      entity={entity}
      readiness={controls.readiness}
      hasActivePack={controls.packs.some((pack) => pack.status === PACK_STATUS.active && !controls.available.some((available) => available.key === pack.packKey && available.isExcluded))}
      incidents={incidents}
      now={new Date().toISOString()}
    />
  );
}
