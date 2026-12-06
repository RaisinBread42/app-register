import {RESOURCE_KIND, SCORE_CAUSE} from '@/lib/constants';
import {handle, jsonObject, ok, signedInPerson} from '@/lib/api/http';
import {getDependency} from '@/lib/services/dependencies';
import {withdrawNotAffected, type NotAffectedInput} from '@/lib/services/not-affected';
import {syncAppNoticesSafely} from '@/lib/services/notices';
import {recordDriftBeforeEdit} from '@/lib/services/score-history';

type Context = {params: Promise<{id: string; dependencyId: string}>};

/**
 * POST /api/apps/:id/dependencies/:dependencyId/not-affected/withdraw `{ advisoryId }` → `{ dependency }` ([129]): a
 * person withdraws the Not affected record that applies to the advisory, which counts again at once. The same callers
 * as marking it; one with no record in force is a 400.
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id, dependencyId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session}) => {
      const {userId} = signedInPerson(session);
      const input = jsonObject<NotAffectedInput>(body);
      await recordDriftBeforeEdit(db, workspaceId, id);
      await withdrawNotAffected(db, workspaceId, id, dependencyId, input, actor, userId);
      return ok({dependency: await getDependency(db, workspaceId, dependencyId)}, {kind: RESOURCE_KIND.dependency, id: dependencyId});
    },
    {isRefusedToAgents: true, afterCommit: ({db, workspaceId}) => syncAppNoticesSafely(db, workspaceId, id, SCORE_CAUSE.dependencyEdit)},
  );
}
