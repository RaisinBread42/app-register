import {API_KEY_SCOPE} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {fetchIconAgain} from '@/lib/services/app-icons';
import {getApp} from '@/lib/services/apps';
import {nodeIconNetwork} from '@/lib/services/icon-network';

/** POST /api/apps/:id/icon/refresh → `{ app }` ([80]): fetches the icon from the app's website again now. A failure is in `app.iconFailure`. Within a minute of the last fetch it answers that one. Safe to repeat. */
export async function POST(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, recordChange}) => {
      await fetchIconAgain(db, workspaceId, id, nodeIconNetwork, new Date(), recordChange);
      return ok({app: await getApp(db, workspaceId, id)});
    },
    {requiredScope: API_KEY_SCOPE.appsWrite, isSafeToRepeat: true},
  );
}
