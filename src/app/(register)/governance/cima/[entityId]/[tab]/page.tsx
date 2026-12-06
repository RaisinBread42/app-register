import {notFound} from 'next/navigation';
import {CIMA_TAB, ENTITY_ACTION, MEMBER_ROLE, mayOnEntity} from '@/lib/constants';
import {apiClient} from '@/lib/ui/api-client';
import {CIMA_RECORD_TABS} from '@/lib/ui/cima';
import {keysFor} from '../../../../_components/idempotency-keys';
import {CimaEmptyTab} from '../CimaEmptyTab';
import {loadEntity} from '../load-entity';
import {EntityAssetsView} from './EntityAssetsView';

/** [93] A tab that holds records ([94]–[107] fill each one in): for now, what goes there. An unknown tab is the 404 page. */
export default async function CimaRecordTabPage({params}: {params: Promise<{entityId: string; tab: string}>}) {
  const {entityId, tab} = await params;
  const recordTab = CIMA_RECORD_TABS.find((value) => value === tab);
  if (!recordTab) {
    notFound();
  }
  if (recordTab === CIMA_TAB.assets) {
    return assetsTab(entityId);
  }
  return <CimaEmptyTab tab={recordTab} />;
}

/**
 * [96] The Assets tab: a filtered view of the register's applications linked to the entity, with their CIMA facts, gaps
 * and the orphans. Applications are added and edited in the register; here they are only linked, described and imported.
 */
async function assetsTab(entityId: string) {
  const entity = await loadEntity(entityId);
  const client = apiClient();
  const [register, {user}] = await Promise.all([client.listEntityAssets(entityId), client.currentSession()]);
  const mayRecord = !entity.archivedAt && mayOnEntity(ENTITY_ACTION.record, entity.myRole, user?.role === MEMBER_ROLE.admin);
  const linked = new Set(register.assets.map((asset) => asset.app.id));
  const linkable = mayRecord ? (await client.listApps()).filter((app) => !linked.has(app.id)).map(({id, name}) => ({id, name})) : [];
  return (
    <EntityAssetsView
      entityId={entityId}
      register={register}
      mayRecord={mayRecord}
      linkable={linkable}
      keys={{link: crypto.randomUUID(), import: crypto.randomUUID(), edit: keysFor(register.assets), remove: keysFor(register.assets), evidence: keysFor(register.assets)}}
    />
  );
}
