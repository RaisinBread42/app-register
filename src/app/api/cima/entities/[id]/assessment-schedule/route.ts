import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {setAssessmentSchedule, type ScheduleInput} from '@/lib/services/cima-assessments';

/**
 * POST /api/cima/entities/:id/assessment-schedule `{ firstDueOn?, requiresIndependence?, hasMonthlyBoardPack? }` →
 * `{ register }` ([101], T06, AC4): the compliance owner (or a tenant admin), signed in, sets and approves the schedule.
 * Only the fields sent change; switching the monthly board pack off leaves the annual assessment as it is.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      ok({register: await setAssessmentSchedule(db, workspaceId, id, jsonObject<ScheduleInput>(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.cimaAssessments, id}),
    {entity: {id, action: ENTITY_ACTION.manage}},
  );
}
