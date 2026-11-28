import {RESOURCE_KIND, SCORE_CAUSE} from '@/lib/constants';
import {handle, jsonObject, ok} from '@/lib/api/http';
import {changeMatchStatus, type StatusChange} from '@/lib/services/notice-actions';
import {getMatch} from '@/lib/services/notices';
import {recordDriftBeforeEdit, recordNoticeScores} from '@/lib/services/score-history';

type Context = {params: Promise<{id: string}>};

/**
 * POST /api/notice-matches/:id/status → `{ match }`: review, snooze (date + reason), mark handled (evidence) or reopen.
 * [36] Handling a notice a person entered stops it counting, so the app's score is recorded after.
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      // [33] Dates that passed since the app's last reading are recorded before a status change can move its score.
      await recordDriftBeforeEdit(db, workspaceId, (await getMatch(db, workspaceId, id)).app.id);
      await changeMatchStatus(db, workspaceId, id, jsonObject<StatusChange>(body), actor);
      return ok({match: await getMatch(db, workspaceId, id)}, {kind: RESOURCE_KIND.noticeMatch, id});
    },
    {afterCommit: ({db, workspaceId}, result) => recordNoticeScores(db, workspaceId, result.body, SCORE_CAUSE.noticeAction)},
  );
}
