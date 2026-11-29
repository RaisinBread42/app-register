import {handle, noContent} from '@/lib/api/http';
import {removeRelationship} from '@/lib/services/relationships';

/**
 * DELETE /api/apps/:id/relationships/:relationshipId → 204 ([44]): removes it (the record and its history stay), with an
 * audit event. A repeat changes nothing. Like every delete, it needs a signed-in user or a full-access key.
 */
export async function DELETE(request: Request, {params}: {params: Promise<{id: string; relationshipId: string}>}): Promise<Response> {
  const {id, relationshipId} = await params;
  return handle(
    request,
    async ({db, workspaceId, actor}) => {
      await removeRelationship(db, workspaceId, id, relationshipId, actor);
      return noContent();
    },
  );
}
