import {API_KEY_SCOPE} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {chooseInitials} from '@/lib/services/app-icons';
import {getApp} from '@/lib/services/apps';

/** POST /api/apps/:id/icon/initials → `{ app }` ([80]): forgets the fetched icon; the initials show. Safe to repeat. */
export async function POST(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, recordChange}) => {
      await chooseInitials(db, workspaceId, id, recordChange);
      return ok({app: await getApp(db, workspaceId, id)});
    },
    {requiredScope: API_KEY_SCOPE.appsWrite, isSafeToRepeat: true},
  );
}
