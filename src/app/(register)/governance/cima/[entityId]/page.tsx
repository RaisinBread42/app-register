import {apiClient} from '@/lib/ui/api-client';
import {EntityOverview} from './EntityOverview';
import {loadEntity} from './load-entity';

/**
 * [93] A legal entity's Overview tab: what is missing from its profile first, then what the overview will hold.
 * [100] An overdue or to-notify-now incident comes before everything, and overrides any positive summary.
 */
export default async function CimaEntityOverviewPage({params}: {params: Promise<{entityId: string}>}) {
  const {entityId} = await params;
  const [entity, incidents] = await Promise.all([loadEntity(entityId), apiClient().listCimaIncidents(entityId)]);
  return <EntityOverview entity={entity} incidents={incidents} now={new Date().toISOString()} />;
}
