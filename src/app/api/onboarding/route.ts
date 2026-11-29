import {handle, ok} from '@/lib/api/http';
import {API_KEY_SCOPE} from '@/lib/constants';
import {getOnboarding} from '@/lib/services/onboarding';

/**
 * GET /api/onboarding → `{ onboarding: { steps, isDismissed, demoLoadedAt } }` ([38]): the first-run checklist and whether the
 * workspace holds demo data. A key that reads the applications may read it too, so an integration can tell demo data apart.
 */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok({onboarding: await getOnboarding(db, workspaceId)}), {requiredScope: API_KEY_SCOPE.appsRead});
}
