import {created, handle, jsonObject, ok} from '@/lib/api/http';
import {API_KEY_SCOPE, DEPLOY_REPORT_MAX_BYTES, HTTP_STATUS} from '@/lib/constants';
import {assertKeyMayReportFor} from '@/lib/services/api-keys';
import {checkDeployedVersions, receiveDeployReport} from '@/lib/services/deploy-reports';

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
  return handle(
    request,
    async ({db, workspaceId, body, session, actor}) => {
      await assertKeyMayReportFor(db, workspaceId, actor.keyId, id);
      const {report, isNew} = await receiveDeployReport(db, workspaceId, id, jsonObject(body), {isAddOnly: Boolean(session?.agentName)});
      return isNew ? created({report}) : ok({report});
    },
    {
      requiredScope: API_KEY_SCOPE.deploysWrite,
      isSafeToRepeat: true,
      maxBodyBytes: DEPLOY_REPORT_MAX_BYTES,
      afterCommit: async ({db, workspaceId}, result) => {
        if (result.status === HTTP_STATUS.created) {
          await checkDeployedVersions(db, workspaceId, (result.body as {report: {id: string}}).report.id);
        }
      },
    },
  );
}
