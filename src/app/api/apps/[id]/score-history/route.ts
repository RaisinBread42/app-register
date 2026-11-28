import {API_KEY_SCOPE} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {getAppHealth} from '@/lib/services/apps';
import {NotFoundError} from '@/lib/services/errors';
import {scoreHistory} from '@/lib/services/score-history';

type Context = {params: Promise<{id: string}>};

/** GET /api/apps/:id/score-history → `{ snapshots }` ([33]): every stored score of the app, oldest first, with the deductions behind each. */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId}) => {
      if (!(await getAppHealth(db, workspaceId, id))) {
        throw new NotFoundError('App not found');
      }
      return ok({snapshots: await scoreHistory(db, workspaceId, id)});
    },
    {requiredScope: API_KEY_SCOPE.appsRead},
  );
}
