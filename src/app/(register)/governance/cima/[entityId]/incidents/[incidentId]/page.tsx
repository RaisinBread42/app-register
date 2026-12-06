import {notFound} from 'next/navigation';
import {ENTITY_ACTION, HTTP_STATUS, MEMBER_ROLE, mayOnEntity} from '@/lib/constants';
import {ApiError, apiClient, type CimaIncident} from '@/lib/ui/api-client';
import {keysFor} from '../../../../../_components/idempotency-keys';
import {loadEntity} from '../../load-entity';
import {IncidentDetailView} from './IncidentDetailView';

async function loadIncident(entityId: string, incidentId: string): Promise<CimaIncident> {
  try {
    return await apiClient().getCimaIncident(entityId, incidentId);
  } catch (error) {
    if (error instanceof ApiError && error.status === HTTP_STATUS.notFound) {
      notFound();
    }
    throw error;
  }
}

/**
 * [100] One incident: where it stands on the 72-hour clock and the next step first, then its notifications, the
 * deadlines the verified sources set, what is known, the recovery checks, the chronology and the corrections.
 */
export default async function CimaIncidentPage({params}: {params: Promise<{entityId: string; incidentId: string}>}) {
  const {entityId, incidentId} = await params;
  const entity = await loadEntity(entityId);
  const client = apiClient();
  const [incident, {user}] = await Promise.all([loadIncident(entityId, incidentId), client.currentSession()]);
  const isAdmin = user?.role === MEMBER_ROLE.admin;
  const isOpen = !entity.archivedAt;
  const mayRecord = isOpen && mayOnEntity(ENTITY_ACTION.record, entity.myRole, isAdmin);
  const mayApprove = isOpen && mayOnEntity(ENTITY_ACTION.approve, entity.myRole, isAdmin);
  const people = mayRecord ? (await client.listPeople()).map(({id, name}) => ({id, name})) : [];
  return (
    <IncidentDetailView
      entity={entity}
      incident={incident}
      mayRecord={mayRecord}
      mayApprove={mayApprove}
      people={people}
      now={new Date().toISOString()}
      keys={{
        details: crypto.randomUUID(),
        checks: crypto.randomUUID(),
        chronology: crypto.randomUUID(),
        correction: crypto.randomUUID(),
        close: crypto.randomUUID(),
        draft: crypto.randomUUID(),
        approve: keysFor(incident.notifications),
        sent: keysFor(incident.notifications),
      }}
    />
  );
}
