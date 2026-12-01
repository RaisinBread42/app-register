import {handle, jsonObject, noContent} from '@/lib/api/http';
import {assertPasswordSignIn} from '@/lib/auth-provider';
import {changePassword} from '@/lib/services/sessions';
import {ValidationError} from '@/lib/services/errors';

/**
 * POST /api/sessions/current/password `{ currentPassword, newPassword }` → 204 ([37]): the
 * signed-in user changes their own password. Their other sessions end; this one stays. [82] 404 with Cognito sign-in:
 * the password is Cognito's.
 */
export function POST(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, body, session}) => {
      assertPasswordSignIn();
      if (!session) {
        throw new ValidationError('Only a signed-in user can change their password');
      }
      await changePassword(db, session.userId, session.token, jsonObject(body));
      return noContent();
    },
    // [59] Never through an AI agent's session.
    {isSafeToRepeat: true, isRefusedToAgents: true},
  );
}
