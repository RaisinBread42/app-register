import {handlePublic, jsonObject, ok} from '@/lib/api/http';
import {isCognitoSignIn} from '@/lib/auth-provider';
import {waitingForWorkspace} from '@/lib/services/cognito-sign-in';
import {NotFoundError} from '@/lib/services/errors';

/**
 * POST /api/sessions/cognito/invitations `{ reference }` → `{ email, invitations }` ([111]). No token needed. The UI
 * server calls it each time the sign-in page shows someone Cognito signed in who is in no workspace yet: `reference` is
 * the sealed, short-lived one the `no-workspace` 403 of POST /api/sessions/cognito gave. Answers their email and every
 * open invitation, newest first. A missing, changed, made-up or ended reference is a 401. 404 unless AUTH_PROVIDER is
 * `cognito`.
 */
export function POST(request: Request): Promise<Response> {
  return handlePublic(request, async ({db, body}) => {
    if (!isCognitoSignIn()) {
      throw new NotFoundError('Sign-in with AWS Cognito is off');
    }
    return ok(await waitingForWorkspace(db, jsonObject<{reference?: unknown}>(body).reference));
  });
}
