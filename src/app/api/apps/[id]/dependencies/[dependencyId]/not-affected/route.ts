import {RESOURCE_KIND, SCORE_CAUSE} from '@/lib/constants';
import {created, handle, jsonObject, signedInPerson} from '@/lib/api/http';
import {getDependency} from '@/lib/services/dependencies';
import {markNotAffected, type NotAffectedInput} from '@/lib/services/not-affected';
import {syncAppNoticesSafely} from '@/lib/services/notices';
import {recordDriftBeforeEdit} from '@/lib/services/score-history';

type Context = {params: Promise<{id: string; dependencyId: string}>};

/**
 * POST /api/apps/:id/dependencies/:dependencyId/not-affected `{ advisoryId, reason }` → 201 `{ dependency }` ([129]):
 * a person records that an advisory monitoring found does not affect the version in use. A signed-in person only, as
 * for a notice's status: an API key or an AI agent gets 403, since this is a risk decision a person makes. The app's
 * notices are synced and its score recorded after it commits.
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id, dependencyId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session}) => {
      const {userId} = signedInPerson(session);
      const input = jsonObject<NotAffectedInput>(body);
      await recordDriftBeforeEdit(db, workspaceId, id);
      await markNotAffected(db, workspaceId, id, dependencyId, input, actor, userId);
      return created({dependency: await getDependency(db, workspaceId, dependencyId)}, {kind: RESOURCE_KIND.dependency, id: dependencyId});
    },
    {isRefusedToAgents: true, afterCommit: ({db, workspaceId}) => syncAppNoticesSafely(db, workspaceId, id, SCORE_CAUSE.dependencyEdit)},
  );
}
