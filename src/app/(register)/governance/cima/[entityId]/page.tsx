import {EntityOverview} from './EntityOverview';
import {loadEntity} from './load-entity';

/** [93] A legal entity's Overview tab: what is missing from its profile first, then what the overview will hold. */
export default async function CimaEntityOverviewPage({params}: {params: Promise<{entityId: string}>}) {
  const {entityId} = await params;
  return <EntityOverview entity={await loadEntity(entityId)} />;
}
