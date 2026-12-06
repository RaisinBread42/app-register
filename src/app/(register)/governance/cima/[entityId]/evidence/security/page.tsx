import {ENTITY_ACTION, MEMBER_ROLE, mayOnEntity} from '@/lib/constants';
import {apiClient} from '@/lib/ui/api-client';
import {keysFor} from '../../../../../_components/idempotency-keys';
import {loadEntity} from '../../load-entity';
import {SecurityView} from './SecurityView';

/**
 * [103] A legal entity's technical security evidence, under Evidence & Findings: one evidence task per area with its
 * cadence, the outside scanner and test results imported for it, and the critical dependency notices on its applications.
 * What each person may do follows their role on the entity; an archived entity is read only.
 */
export default async function CimaSecurityPage({params}: {params: Promise<{entityId: string}>}) {
  const {entityId} = await params;
  const entity = await loadEntity(entityId);
  const client = apiClient();
  const [overview, {user}] = await Promise.all([client.getSecurityOverview(entityId), client.currentSession()]);
  const isAdmin = user?.role === MEMBER_ROLE.admin;
  const isOpen = !entity.archivedAt;
  const mayRecord = isOpen && mayOnEntity(ENTITY_ACTION.record, entity.myRole, isAdmin);
  // Evidence to link and owners to name are only offered in the forms of those who may record.
  const [vault, roles] = mayRecord ? await Promise.all([client.listEvidence(entityId), client.listEntityRoles(entityId)]) : [null, []];
  return (
    <SecurityView
      entity={entity}
      overview={overview}
      evidence={(vault?.evidence ?? []).filter((evidence) => !evidence.archivedAt).map((evidence) => ({id: evidence.id, label: evidence.title}))}
      owners={[...new Map(roles.filter((role) => !role.removedAt).map((role) => [role.user.id, role.user])).values()]}
      userId={user?.id ?? null}
      mayRecord={mayRecord}
      mayApprove={isOpen && mayOnEntity(ENTITY_ACTION.approve, entity.myRole, isAdmin)}
      keys={{setUp: crypto.randomUUID(), import: crypto.randomUUID(), edit: keysFor(overview.tasks), approve: keysFor(overview.tasks)}}
      now={new Date().toISOString()}
    />
  );
}
