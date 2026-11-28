import {API_QUERY, RESOURCE_KIND, SCORE_CAUSE} from '@/lib/constants';
import {created, handle, jsonObject, ok} from '@/lib/api/http';
import {enterNotice, type EnteredNoticeInput} from '@/lib/services/entered-notices';
import {getNotice, listNotices} from '@/lib/services/notices';
import {recordNoticeScores} from '@/lib/services/score-history';

/** GET /api/notices?appId=&severity=&category=&state= → `{ notices: Notice[] }` (open ones by default) */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => {
    const query = new URL(request.url).searchParams;
    const notices = await listNotices(db, workspaceId, {
      appId: query.get(API_QUERY.appId),
      severity: query.get(API_QUERY.severity),
      category: query.get(API_QUERY.category),
      state: query.get(API_QUERY.state),
    });
    return ok({notices});
  });
}

/**
 * POST /api/notices `{ category: licensing | pricing, severity, title, summary, effectiveOn?, sourceUrl?, appIds }`
 * → 201 `{ notice }` ([36]): a licensing or pricing notice entered by a person, linked to each app, with an audit event per app.
 */
export function POST(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      const id = await enterNotice(db, workspaceId, jsonObject<EnteredNoticeInput>(body), actor);
      return created({notice: await getNotice(db, workspaceId, id)}, {kind: RESOURCE_KIND.notice, id});
    },
    {afterCommit: ({db, workspaceId}, result) => recordNoticeScores(db, workspaceId, result.body, SCORE_CAUSE.noticeEntered)},
  );
}
