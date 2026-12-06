import {RESOURCE_KIND, SCORE_CAUSE} from '@/lib/constants';
import {created, handle, jsonObject, signedInPerson} from '@/lib/api/http';
import {getApp} from '@/lib/services/apps';
import {markIndirectNotAffected} from '@/lib/services/indirect-not-affected';
import type {NotAffectedInput} from '@/lib/services/not-affected';
import {syncAppNoticesSafely} from '@/lib/services/notices';
import {recordDriftBeforeEdit} from '@/lib/services/score-history';

type Context = {params: Promise<{id: string; packageId: string}>};

/**
 * POST /api/apps/:id/indirect-packages/:packageId/not-affected `{ advisoryId, reason }` → 201 `{ app }` ([130] AC8): a
 * person records that an advisory OSV found does not affect the version of an indirect package the app has installed,
 * with [129]'s rules. A signed-in person only: an API key or an AI agent gets 403. The app's notices are synced and its
 * score recorded after it commits.
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id, packageId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session}) => {
      const {userId} = signedInPerson(session);
      const input = jsonObject<NotAffectedInput>(body);
      await recordDriftBeforeEdit(db, workspaceId, id);
      await markIndirectNotAffected(db, workspaceId, id, packageId, input, actor, userId);
      return created({app: await getApp(db, workspaceId, id)}, {kind: RESOURCE_KIND.app, id});
    },
    {isRefusedToAgents: true, afterCommit: ({db, workspaceId}) => syncAppNoticesSafely(db, workspaceId, id, SCORE_CAUSE.dependencyEdit)},
  );
}
