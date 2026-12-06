import {API_KEY_SCOPE, API_QUERY, APP_STATE, APP_STATES, RESOURCE_KIND, SCORE_CAUSE} from '@/lib/constants';
import {created, handle, jsonObject, ok} from '@/lib/api/http';
import {iconAfterSave} from '@/lib/services/app-icons';
import {createApp, listActiveApps, listArchivedApps, type CreateAppInput} from '@/lib/services/apps';
import {ValidationError} from '@/lib/services/errors';
import {syncAppNoticesSafely} from '@/lib/services/notices';
import {linkCodeLinkAfterSave} from '@/lib/services/source-sync';

/** GET /api/apps?kind=&sort=&noticeDeadlineWithinDays=&state= → `{ apps: App[] }`; `state=archived` lists archived apps by name (the other filters do not apply). */
export function GET(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId}) => {
      const params = new URL(request.url).searchParams;
      const state = params.get(API_QUERY.state) ?? APP_STATE.active;
      if (!(APP_STATES as readonly string[]).includes(state)) {
        throw new ValidationError(`state must be one of: ${APP_STATES.join(', ')}`);
      }
      if (state === APP_STATE.archived) {
        return ok({apps: await listArchivedApps(db, workspaceId)});
      }
      const apps = await listActiveApps(db, workspaceId, {
        kind: params.get(API_QUERY.kind),
        sort: params.get(API_QUERY.sort),
        noticeDeadlineWithinDays: params.get(API_QUERY.noticeDeadlineWithinDays),
      });
      return ok({apps});
    },
    {requiredScope: API_KEY_SCOPE.appsRead},
  );
}

/** POST /api/apps → 201 `{ app: AppDetail }` */
export function POST(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      const app = await createApp(db, workspaceId, jsonObject<CreateAppInput>(body), undefined, actor);
      return created({app}, {kind: RESOURCE_KIND.app, id: app.id});
    },
    {
      requiredScope: API_KEY_SCOPE.appsWrite,
      // [34] A contract deadline typed with the app may raise a deadline notice. [80] A website typed with it fetches its icon.
      // [143] A Code link a connected token can read is linked, without holding the answer (not awaited).
      afterCommit: async ({db, workspaceId, actor}, result) => {
        const appId = (result.body as {app: {id: string}}).app.id;
        await syncAppNoticesSafely(db, workspaceId, appId, SCORE_CAUSE.appEdit);
        await iconAfterSave(db, workspaceId, appId);
        void linkCodeLinkAfterSave(db, workspaceId, appId, null, actor);
      },
    },
  );
}
