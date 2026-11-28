import {API_KEY_SCOPE, RESOURCE_KIND, SCORE_CAUSE} from '@/lib/constants';
import {handle, jsonObject, ok} from '@/lib/api/http';
import {getApp} from '@/lib/services/apps';
import {saveContract, type ContractInput} from '@/lib/services/contracts';
import {syncAppNoticesSafely} from '@/lib/services/notices';

type Context = {params: Promise<{id: string}>};

/**
 * POST /api/apps/:id/contract `{ renewalDate, isAutoRenew, noticePeriodDays, timeZone, deadlineOverride }`
 * → `{ app: AppDetail }`. Saves a new version of the contract (the history keeps the old ones).
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      await saveContract(db, workspaceId, id, jsonObject<ContractInput>(body), actor);
      const app = await getApp(db, workspaceId, id);
      return ok({app}, {kind: RESOURCE_KIND.app, id: app.id});
    },
    {requiredScope: API_KEY_SCOPE.appsWrite, afterCommit: ({db, workspaceId}) => syncAppNoticesSafely(db, workspaceId, id, SCORE_CAUSE.contractEdit)},
  );
}
