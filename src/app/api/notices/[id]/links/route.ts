import {RESOURCE_KIND, SCORE_CAUSE} from '@/lib/constants';
import {handle, jsonObject, ok} from '@/lib/api/http';
import {linkEnteredNotice} from '@/lib/services/entered-notices';
import {getNotice} from '@/lib/services/notices';
import {recordNoticeScores} from '@/lib/services/score-history';

type Context = {params: Promise<{id: string}>};

/**
 * POST /api/notices/:id/links `{ appIds }` → `{ notice }` ([36]): links a notice a person entered
 * to more applications. An app it already concerns is left as it is. An audit event per new app.
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      await linkEnteredNotice(db, workspaceId, id, jsonObject<{appIds?: unknown}>(body), actor);
      return ok({notice: await getNotice(db, workspaceId, id)}, {kind: RESOURCE_KIND.notice, id});
    },
    {afterCommit: ({db, workspaceId}, result) => recordNoticeScores(db, workspaceId, result.body, SCORE_CAUSE.noticeEntered)},
  );
}
