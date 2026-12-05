import {created, handle, jsonObject, ok} from '@/lib/api/http';
import {API_KEY_SCOPE, DEPLOY_REPORT_MAX_BYTES, HTTP_STATUS} from '@/lib/constants';
import {checkAfterWrite} from '@/lib/services/dependency-health';
import {receiveDeployReport} from '@/lib/services/deploy-reports';

type Context = {params: Promise<{id: string}>};

/**
 * POST /api/apps/:id/deploy-reports `{ buildId, environment, commit, packages: [{ ecosystem, name, version }] }` →
 * 201 `{ report }` ([85]), or 200 with the first report when that build was already reported (idempotent by build id,
 * so no Idempotency-Key is needed). A deploy key (scope deploys:write), a full-access key or a signed-in session,
 * including an AI agent's (whose report removes nothing). Afterwards the new versions are checked, for a bounded time.
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, session}) => {
      const {report, isNew} = await receiveDeployReport(db, workspaceId, id, jsonObject(body), {isAddOnly: Boolean(session?.agentName)});
      return isNew ? created({report}) : ok({report});
    },
    {
      requiredScope: API_KEY_SCOPE.deploysWrite,
      isSafeToRepeat: true,
      maxBodyBytes: DEPLOY_REPORT_MAX_BYTES,
      afterCommit: async ({db, workspaceId}, result) => (result.status === HTTP_STATUS.created ? checkAfterWrite(db, workspaceId, id) : undefined),
    },
  );
}
