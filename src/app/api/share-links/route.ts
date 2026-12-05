import {RESOURCE_KIND} from '@/lib/constants';
import {created, handle, jsonObject, ok, signedInPerson} from '@/lib/api/http';
import {shareUrl} from '@/lib/public-origin';
import {createShareLink, listShareLinks} from '@/lib/services/share-links';

/** GET /api/share-links → `{ shareLinks }` ([90], Admin only): the read-only links that still work, each with its expiry. */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok({shareLinks: await listShareLinks(db, workspaceId)}), {isAdminOnly: true});
}

/**
 * POST /api/share-links `{ expiresInDays? }` → 201 `{ shareLink }` ([90], an Admin signed in themselves): a read-only
 * link to the workspace summary, naming them as its sharer. Its `token` and `url` are only in this answer; an audit event.
 */
export function POST(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, body, actor, session}) => {
      const {userId} = signedInPerson(session);
      const {link, token} = await createShareLink(db, workspaceId, userId, jsonObject(body), actor);
      return created({shareLink: {...link, token, url: shareUrl(request, token)}}, {kind: RESOURCE_KIND.shareLink, id: link.id});
    },
    {isAdminOnly: true},
  );
}
