import {RESOURCE_KIND, SCORE_CAUSE} from '@/lib/constants';
import {handle, jsonObject, ok, signedInPerson} from '@/lib/api/http';
import {getApp} from '@/lib/services/apps';
import {withdrawIndirectNotAffected} from '@/lib/services/indirect-not-affected';
import type {NotAffectedInput} from '@/lib/services/not-affected';
import {syncAppNoticesSafely} from '@/lib/services/notices';
import {recordDriftBeforeEdit} from '@/lib/services/score-history';

type Context = {params: Promise<{id: string; packageId: string}>};

/**
 * POST /api/apps/:id/indirect-packages/:packageId/not-affected/withdraw `{ advisoryId }` → `{ app }` ([130] AC8): a person
 * withdraws the Not affected record that applies to the advisory on the indirect package, which counts again at once.
 * The same callers as marking it; one with no record in force is a 400.
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id, packageId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session}) => {
      const {userId} = signedInPerson(session);
      const input = jsonObject<NotAffectedInput>(body);
      await recordDriftBeforeEdit(db, workspaceId, id);
      await withdrawIndirectNotAffected(db, workspaceId, id, packageId, input, actor, userId);
      return ok({app: await getApp(db, workspaceId, id)}, {kind: RESOURCE_KIND.app, id});
    },
    {isRefusedToAgents: true, afterCommit: ({db, workspaceId}) => syncAppNoticesSafely(db, workspaceId, id, SCORE_CAUSE.dependencyEdit)},
  );
}
