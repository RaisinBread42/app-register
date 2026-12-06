import {handle, ok} from '@/lib/api/http';
import {API_QUERY} from '@/lib/constants';
import {listRepositoryChoices} from '@/lib/services/discovery';

/**
 * GET /api/settings/source-credentials/:id/repositories → `{ repositories, isCapped, total }` ([113], Admin only): the
 * repositories this token can see, read from the code host now for the Repository field on an application's
 * Dependencies tab ([84]'s list; nothing is stored, and the token is never answered). `organization` (and `project` for
 * Azure DevOps) names where to look for a token that names none; for a token that names its own, either is 400. 503 with
 * the code host's reason when the list cannot be read, never an empty list.
 */
export async function GET(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  const query = new URL(request.url).searchParams;
  return handle(
    request,
    async ({db, workspaceId}) => ok(await listRepositoryChoices(db, workspaceId, id, {organization: query.get(API_QUERY.organization), project: query.get(API_QUERY.project)})),
    {isAdminOnly: true},
  );
}
