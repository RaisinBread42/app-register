import {RESOURCE_KIND} from '@/lib/constants';
import {created, handle, jsonObject, ok} from '@/lib/api/http';
import {assertPasswordSignIn} from '@/lib/auth-provider';
import {addUser, getUser, listUsers, type NewUserInput} from '@/lib/services/users';

/** GET /api/users → `{ users }` ([37], Admin only): everyone with access to the workspace and their role. */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok({users: await listUsers(db, workspaceId)}), {isAdminOnly: true});
}

/**
 * POST /api/users `{ name, email, password, role }` → 201 `{ user }` ([37], Admin only). A new email
 * gets an account with that starting password. An email whose account has access elsewhere is a 400.
 * [82] 404 with Cognito sign-in: nobody sets a password for someone else; members are invited by email ([81]).
 */
export function POST(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      assertPasswordSignIn();
      const id = await addUser(db, workspaceId, jsonObject<NewUserInput>(body), actor);
      return created({user: await getUser(db, workspaceId, id)}, {kind: RESOURCE_KIND.user, id});
    },
    {isAdminOnly: true},
  );
}
