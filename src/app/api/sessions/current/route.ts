import {handle, noContent, ok} from '@/lib/api/http';
import {endSession, sessionUser} from '@/lib/services/sessions';
import {ValidationError} from '@/lib/services/errors';
import {getWorkspace} from '@/lib/services/workspaces';

/**
 * GET /api/sessions/current → `{ user, workspace }` ([37]): who is signed in, with their role.
 * `user` is null when an API key is calling.
 */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId, session}) => {
    if (!session) {
      return ok({user: null, workspace: await getWorkspace(db, workspaceId)});
    }
    return ok(await sessionUser(db, {workspaceId, userId: session.userId, role: session.role}));
  });
}

/** DELETE /api/sessions/current → 204: signs out; the token stops working at once. */
export function DELETE(request: Request): Promise<Response> {
  return handle(request, async ({db, session}) => {
    if (!session) {
      throw new ValidationError('Only a signed-in session can sign out');
    }
    await endSession(db, session.token);
    return noContent();
  });
}
