import {created, handle, jsonObject, ok} from '@/lib/api/http';
import {API_KEY_SCOPE, DEPLOY_REPORT_MAX_BYTES, HTTP_STATUS} from '@/lib/constants';
import {assertKeyMayReportFor} from '@/lib/services/api-keys';
import {checkDeployedVersions, receiveDeployReport} from '@/lib/services/deploy-reports';

/**
 * [85] A deploy report for app `appId`, through `handle()` with the route's scope, key binding and follow-up check.
 * An AI agent's report removes nothing; with `isAlwaysAddOnly` ([89] every report sent through MCP, whatever the
 * credential) no report does. It only ever takes rights away, never adds any.
 */
export function postDeployReport(request: Request, appId: string, {isAlwaysAddOnly = false}: {isAlwaysAddOnly?: boolean} = {}): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, body, session, actor, recordChange}) => {
      await assertKeyMayReportFor(db, workspaceId, actor.keyId, appId);
      const isAddOnly = isAlwaysAddOnly || Boolean(session?.agentName);
      const {report, isNew} = await receiveDeployReport(db, workspaceId, appId, jsonObject(body), {isAddOnly, recordChange});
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
