import {API_KEY_SCOPE} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {refreshAppIcon} from '@/lib/services/app-icons';
import {getApp} from '@/lib/services/apps';

/** POST /api/apps/:id/icon/refresh → `{ app }` ([80]): fetches the icon from the app's website again now. A failure is in `app.iconFailure`. Safe to repeat. */
export async function POST(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId}) => {
      await refreshAppIcon(db, workspaceId, id);
      return ok({app: await getApp(db, workspaceId, id)});
    },
    {requiredScope: API_KEY_SCOPE.appsWrite, isSafeToRepeat: true},
  );
}
