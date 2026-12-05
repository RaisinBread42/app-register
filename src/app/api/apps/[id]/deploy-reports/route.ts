import {postDeployReport} from './post-deploy-report';

type Context = {params: Promise<{id: string}>};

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
