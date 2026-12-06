import {API_KEY_SCOPE} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {getLastDeployed} from '@/lib/services/deploy-history';

type Context = {params: Promise<{id: string}>};

/**
 * GET /api/apps/:id/last-deployed → `{ lastDeployed, moreEnvironments }` ([128]): the latest deploy report of each
 * environment the app has reported, production first, then the most recently deployed (at most
 * LAST_DEPLOYED_MAX_ENVIRONMENTS), and how many more environments there are. Active and archived apps; another
 * workspace's app is a 404. Needs the apps:read scope. The application page's header reads it on every tab.
 */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId}) => ok(await getLastDeployed(db, workspaceId, id)), {requiredScope: API_KEY_SCOPE.appsRead});
}
