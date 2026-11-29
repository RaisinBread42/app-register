import {handle, ok} from '@/lib/api/http';
import {loadDemoData, removeDemoData} from '@/lib/services/onboarding';

/**
 * POST /api/demo-data → `{ onboarding }` ([38], Admin only): loads the fictional demo data into a workspace with no
 * applications and no people (400 otherwise). While it is there, new applications and people are refused.
 * A repeat changes nothing.
 */
export function POST(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok({onboarding: await loadDemoData(db, workspaceId)}), {isSafeToRepeat: true, isAdminOnly: true});
}

/**
 * DELETE /api/demo-data → `{ onboarding, removed: { apps, people, notices } }` ([38], Admin only): removes the demo
 * data in one transaction. Does nothing (all counts 0) when the workspace holds no demo data, so real data is never removed.
 */
export function DELETE(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok(await removeDemoData(db, workspaceId)), {isAdminOnly: true});
}
