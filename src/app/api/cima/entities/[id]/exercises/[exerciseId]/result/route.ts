import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {recordExerciseResult} from '@/lib/services/cima-continuity';

/**
 * POST /api/cima/entities/:id/exercises/:exerciseId/result `{ performedOn, isRecovered, recoveryMinutes?, dataLossMinutes?,
 * exceptions?, followUp?, evidenceId? }` → `{ exercise }` ([104], T08): a person signed in records how the exercise went,
 * once; it is judged against the app's RTO and RPO. Recording it again is a 400. An audit event.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; exerciseId: string}>}): Promise<Response> {
  const {id, exerciseId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      ok({exercise: await recordExerciseResult(db, workspaceId, id, exerciseId, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.recoveryExercise, id: exerciseId}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
