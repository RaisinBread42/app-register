import {API_KEY_SCOPE, RESOURCE_KIND, SCORE_CAUSE} from '@/lib/constants';
import {handle, jsonObject, ok} from '@/lib/api/http';
import {iconAfterSave} from '@/lib/services/app-icons';
import {getApp, updateApp, type UpdateAppInput} from '@/lib/services/apps';
import {syncAppNoticesSafely} from '@/lib/services/notices';
import {codeLinkOf, linkCodeLinkAfterSave} from '@/lib/services/source-sync';

type Context = {params: Promise<{id: string}>};

/** GET /api/apps/:id → `{ app: AppDetail }` */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId}) => ok({app: await getApp(db, workspaceId, id)}), {requiredScope: API_KEY_SCOPE.appsRead});
}

/** PATCH /api/apps/:id → `{ app: AppDetail }` */
export async function PATCH(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  // [143] The Code link before this save: a save that leaves it as it was on a linked app tries no token.
  let codeLinkBefore: string | null = null;
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      codeLinkBefore = await codeLinkOf(db, workspaceId, id);
      const app = await updateApp(db, workspaceId, id, jsonObject<UpdateAppInput>(body), undefined, actor);
      return ok({app}, {kind: RESOURCE_KIND.app, id: app.id});
    },
    // [34] A new renewal date or notice deadline moves the deadline notice too. [80] A new or changed website fetches its icon.
    // [143] A Code link a connected token can read is linked, without holding the answer (not awaited).
    {
      requiredScope: API_KEY_SCOPE.appsWrite,
      afterCommit: async ({db, workspaceId, actor}) => {
        await syncAppNoticesSafely(db, workspaceId, id, SCORE_CAUSE.appEdit);
        await iconAfterSave(db, workspaceId, id);
        void linkCodeLinkAfterSave(db, workspaceId, id, codeLinkBefore, actor);
      },
    },
  );
}
