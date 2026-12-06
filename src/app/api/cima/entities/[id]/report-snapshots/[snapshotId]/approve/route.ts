import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, ok} from '@/lib/api/http';
import {approveSnapshot} from '@/lib/services/cima-report-snapshots';

/**
 * POST /api/cima/entities/:id/report-snapshots/:snapshotId/approve → `{ snapshot }` ([106], AC4): the compliance owner or
 * an independent reviewer, signed in, approves a draft snapshot someone else generated (403 for its generator, an API key
 * or an agent). Its PDFs are stored as approved, and it never changes again. Approving it again is a 400.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; snapshotId: string}>}): Promise<Response> {
  const {id, snapshotId} = await params;
  return handle(
    request,
    async ({db, workspaceId, actor, session, scopes}) => {
      const snapshot = await approveSnapshot(db, workspaceId, id, snapshotId, actor, entityCaller({session, scopes}));
      return ok({snapshot}, {kind: RESOURCE_KIND.reportSnapshot, id: snapshot.id});
    },
    {entity: {id, action: ENTITY_ACTION.approve}},
  );
}
