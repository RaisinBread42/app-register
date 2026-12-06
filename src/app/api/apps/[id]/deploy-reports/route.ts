import {API_KEY_SCOPE, API_QUERY} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {listDeployReports} from '@/lib/services/deploy-history';
import {postDeployReport} from './post-deploy-report';

type Context = {params: Promise<{id: string}>};

/**
 * GET /api/apps/:id/deploy-reports?limit=&before= → `{ reports, nextCursor }` ([128]): the app's deploy reports newest
 * first (20 unless `limit` says otherwise, at most 100). A production report has what it changed; another environment's
 * changes nothing and has what it runs differently from production. `before` is the previous page's `nextCursor`.
 * Active and archived apps; another workspace's app is a 404. Needs the apps:read scope. Read-only.
 */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId}) => {
      const query = new URL(request.url).searchParams;
      return ok(await listDeployReports(db, workspaceId, id, {limit: query.get(API_QUERY.limit), before: query.get(API_QUERY.before)}));
    },
    {requiredScope: API_KEY_SCOPE.appsRead},
  );
}

/**
 * POST /api/apps/:id/deploy-reports `{ buildId, environment?, component?, commit, packages: [{ ecosystem, name, version }] }`
 * → 201 `{ report }` ([85]), or 200 with the first report when that build was already reported for that environment
 * (so no Idempotency-Key is needed). A deploy key (scope deploys:write) for this application (another app is a 404),
 * a full-access key or a signed-in session, including an AI agent's (whose report removes nothing). Afterwards a
 * production report's versions are checked, for a bounded time; only that check closes notices.
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return postDeployReport(request, id);
}
