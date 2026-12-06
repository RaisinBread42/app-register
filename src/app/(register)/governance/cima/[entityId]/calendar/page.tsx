import {ENTITY_ACTION, MEMBER_ROLE, mayOnEntity} from '@/lib/constants';
import {apiClient} from '@/lib/ui/api-client';
import {keysFor} from '../../../../_components/idempotency-keys';
import {loadEntity} from '../load-entity';
import {CalendarView} from './CalendarView';

/**
 * [102] A legal entity's Calendar tab: every date it owes something by, read from its registers (nothing is copied),
 * overdue first, with the reminder offsets and how each reminder went. The compliance owner changes the offsets and
 * retries a failed reminder.
 */
export default async function CimaCalendarPage({params}: {params: Promise<{entityId: string}>}) {
  const {entityId} = await params;
  const entity = await loadEntity(entityId);
  const client = apiClient();
  const [calendar, {user}] = await Promise.all([client.getCalendar(entityId), client.currentSession()]);
  const mayManage = !entity.archivedAt && mayOnEntity(ENTITY_ACTION.manage, entity.myRole, user?.role === MEMBER_ROLE.admin);
  return <CalendarView entity={entity} calendar={calendar} mayManage={mayManage} keys={{reminders: crypto.randomUUID(), retry: keysFor(calendar.deliveries)}} />;
}
