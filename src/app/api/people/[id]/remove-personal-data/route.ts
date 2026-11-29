import {handle, ok} from '@/lib/api/http';
import {removePersonalData} from '@/lib/services/personal-data';

/**
 * POST /api/people/:id/remove-personal-data → `{ person }` ([41], Admin only): replaces the person's name and email; they
 * then read "Removed person" everywhere, and the audit trail stays as it was. Refused while they own or back up an
 * active application. A repeat changes nothing.
 */
export function POST(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, actor}) => ok({person: await removePersonalData(db, workspaceId, (await params).id, actor)}),
    {isSafeToRepeat: true, isAdminOnly: true},
  );
}
