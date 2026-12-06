import {ENTITY_ACTION, MEMBER_ROLE, mayOnEntity} from '@/lib/constants';
import {apiClient} from '@/lib/ui/api-client';
import {keysFor} from '../../../../_components/idempotency-keys';
import {loadEntity} from '../load-entity';
import {ControlsView} from './ControlsView';

/**
 * [94] A legal entity's Controls tab: its control packs (loaded, reviewed, published) and each control with its source
 * clause and status, filtered and searched in the browser. What each person may do follows their role on the entity.
 */
export default async function CimaControlsPage({params}: {params: Promise<{entityId: string}>}) {
  const {entityId} = await params;
  const entity = await loadEntity(entityId);
  const client = apiClient();
  const [view, {user}] = await Promise.all([client.listEntityControls(entityId), client.currentSession()]);
  const isAdmin = user?.role === MEMBER_ROLE.admin;
  const isOpen = !entity.archivedAt;
  const mayRecord = isOpen && mayOnEntity(ENTITY_ACTION.record, entity.myRole, isAdmin);
  const mayManage = isOpen && mayOnEntity(ENTITY_ACTION.manage, entity.myRole, isAdmin);
  const members = mayRecord ? (await client.listEntityRoles(entityId)).map((role) => role.user) : [];
  return (
    <ControlsView
      entity={entity}
      view={view}
      mayRecord={mayRecord}
      mayApprove={isOpen && mayOnEntity(ENTITY_ACTION.approve, entity.myRole, isAdmin)}
      mayManage={mayManage}
      owners={members}
      userId={user?.id ?? null}
      keys={{
        load: crypto.randomUUID(),
        review: crypto.randomUUID(),
        publish: crypto.randomUUID(),
        change: keysFor(view.controls),
        approve: keysFor(view.controls),
        proposals: Object.fromEntries(view.available.filter((pack) => pack.isPreview).map((pack) => [pack.key, {load: crypto.randomUUID(), review: crypto.randomUUID()}])),
      }}
    />
  );
}
