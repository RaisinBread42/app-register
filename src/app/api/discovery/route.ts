import {handle, ok} from '@/lib/api/http';
import {API_KEY_SCOPE} from '@/lib/constants';
import {getDiscovery} from '@/lib/services/discovery';

/**
 * GET /api/discovery → `{ sources, candidates }` ([84]): the sources "Where are your apps?" offers and what each has
 * connected (never a token), and the applications they found that wait to be added (open proposals about no application
 * yet), with the guessed owner (an active person whose email matched), why one starts unticked, and the packages or
 * people found.
 */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok(await getDiscovery(db, workspaceId)), {requiredScope: API_KEY_SCOPE.appsRead});
}
