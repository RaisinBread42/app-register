import {handle, ok} from '@/lib/api/http';
import {dismissChecklist} from '@/lib/services/onboarding';

/** POST /api/onboarding/dismiss → `{ onboarding }` ([38]): hides the first-run checklist for the workspace. A repeat is harmless. */
export function POST(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId, recordChange}) => ok({onboarding: await dismissChecklist(db, workspaceId, recordChange)}), {isSafeToRepeat: true});
}
