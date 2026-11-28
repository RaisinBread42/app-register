import {API_KEY_SCOPE, RESOURCE_KIND, SCORE_CAUSE} from '@/lib/constants';
import {handle, jsonObject, ok} from '@/lib/api/http';
import {getApp, updateApp, type UpdateAppInput} from '@/lib/services/apps';
import {syncAppNoticesSafely} from '@/lib/services/notices';

type Context = {params: Promise<{id: string}>};

/** GET /api/apps/:id → `{ app: AppDetail }` */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId}) => ok({app: await getApp(db, workspaceId, id)}), {requiredScope: API_KEY_SCOPE.appsRead});
}

/** PATCH /api/apps/:id → `{ app: AppDetail }` */
export async function PATCH(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      const app = await updateApp(db, workspaceId, id, jsonObject<UpdateAppInput>(body), undefined, actor);
      return ok({app}, {kind: RESOURCE_KIND.app, id: app.id});
    },
    // [34] A new renewal date or notice deadline moves the deadline notice too.
    {requiredScope: API_KEY_SCOPE.appsWrite, afterCommit: ({db, workspaceId}) => syncAppNoticesSafely(db, workspaceId, id, SCORE_CAUSE.appEdit)},
  );
}
