import {RESOURCE_KIND} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {getShareLink, revokeShareLink} from '@/lib/services/share-links';

/** POST /api/share-links/:id/revoke → `{ shareLink }` ([90], Admin only): the link stops working at once; an audit event. A repeat changes nothing. */
export async function POST(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, actor}) => {
      await revokeShareLink(db, workspaceId, id, actor);
      return ok({shareLink: {...(await getShareLink(db, workspaceId, id)), token: null, url: null}}, {kind: RESOURCE_KIND.shareLink, id});
    },
    {isAdminOnly: true},
  );
}
